import Gio from '../lib/gio.js';
import { errorMessage, isCancelled } from '../lib/errors.js';
import { hasNavigatorField, layoutFromOryxJson } from '../core/layout/from-oryx.js';
import type { Layout } from '../core/layout/model.js';
import type { LayoutSource } from '../core/status.js';
import { LayoutCache } from './cache.js';
import { readFromKeymapp } from './keymapp-cache.js';
import { OryxApiClient } from './oryx-api.js';

export interface LayoutResult {
    layout: Layout;
    source: LayoutSource;
    /** Why earlier sources failed; useful when `source` is `stale-cache`. */
    reasons: string[];
    /** Why Oryx did not give it, if it was asked. */
    downloadError: string | null;
    /** Why the downloaded layout could not be saved, if so. */
    notSaved: string | null;
}

/** Downloads a revision; `OryxApiClient` in production. */
export interface RevisionFetcher {
    fetchRevision(layoutId: string, revisionId: string, cancellable: Gio.Cancellable | null): Promise<unknown>;
    destroy(): void;
}

/** Stores raw revisions; `LayoutCache` in production. */
export interface RevisionStore {
    read(layoutId: string, revisionId: string, cancellable: Gio.Cancellable | null): Promise<unknown | null>;
    write(layoutId: string, revisionId: string, json: unknown, cancellable: Gio.Cancellable | null): Promise<void>;
    latestFor(
        layoutId: string,
        excludeRevisionId: string,
        cancellable: Gio.Cancellable | null,
    ): Promise<{ revisionId: string; json: unknown } | null>;
}

/** Reads a revision from Keymapp's cache; `readFromKeymapp` in production. */
export type KeymappReader = (revisionId: string, cancellable: Gio.Cancellable | null) => Promise<unknown | null>;

export class LayoutUnavailableError extends Error {
    constructor(
        readonly layoutId: string,
        readonly revisionId: string,
        readonly reasons: string[],
        readonly downloadError: string | null = null,
    ) {
        super(`Layout ${layoutId}/${revisionId} is not available: ${reasons.join('; ')}`);
        this.name = 'LayoutUnavailableError';
    }
}

export interface LayoutServiceOptions {
    api?: RevisionFetcher;
    cache?: RevisionStore;
    keymapp?: KeymappReader;
}

/**
 * Provides the layout flashed on the keyboard. Sources, in order: our own disk cache, the Oryx
 * API (the result is cached) and Keymapp's cache. If all of them fail, the most recent cached
 * revision of the same layout is returned as `stale-cache`: an older layout beats no overlay.
 *
 * A cached revision saved before Navigators were requested is downloaded again once; until that
 * works, it is still used, just without Navigators. Asked to refresh, the cached copy is the fallback too.
 */
export class LayoutService {
    private readonly api: RevisionFetcher;
    private readonly cache: RevisionStore;
    private readonly keymapp: KeymappReader;
    private cancellable = new Gio.Cancellable();

    constructor(options: LayoutServiceOptions = {}) {
        this.api = options.api ?? new OryxApiClient();
        this.cache = options.cache ?? new LayoutCache();
        this.keymapp = options.keymapp ?? ((revisionId, cancellable) => readFromKeymapp(revisionId, cancellable));
    }

    async get(layoutId: string, revisionId: string, { forceRefresh = false } = {}): Promise<LayoutResult> {
        const cancellable = this.cancellable;
        const reasons: string[] = [];
        let downloadError: string | null = null;

        const attempt = async (source: LayoutSource, load: () => Promise<unknown | null>): Promise<LayoutResult | null> => {
            try {
                const json = await load();
                if (json === null) {
                    reasons.push(`${source}: not found`);
                    return null;
                }
                const layout = layoutFromOryxJson(json);
                if (layout.layoutId !== layoutId || (layout.revisionId !== revisionId && source !== 'stale-cache')) {
                    throw new Error(`it is another layout, ${layout.layoutId}/${layout.revisionId}`);
                }
                return { layout, source, reasons, downloadError, notSaved: null };
            } catch (e) {
                if (isCancelled(e)) {
                    throw e;
                }
                reasons.push(`${source}: ${errorMessage(e)}`);
                if (source === 'oryx-api') {
                    downloadError = errorMessage(e);
                }
                return null;
            }
        };

        let json: unknown = null;
        const cached = await attempt('cache', async () => (json = await this.cache.read(layoutId, revisionId, cancellable)));
        if (cached && !forceRefresh && hasNavigatorField(json)) {
            return cached;
        }

        let fetched: unknown = null;
        const fromApi = await attempt('oryx-api', async () => {
            fetched = await this.api.fetchRevision(layoutId, revisionId, cancellable);
            return fetched;
        });
        if (fromApi) {
            return { ...fromApi, notSaved: await this.store(layoutId, revisionId, fetched, cancellable) };
        }
        if (cached) {
            return { ...cached, downloadError };
        }

        const fromKeymapp = await attempt('keymapp', () => this.keymapp(revisionId, cancellable));
        if (fromKeymapp) {
            return fromKeymapp;
        }

        const stale = await attempt('stale-cache', async () => {
            const latest = await this.cache.latestFor(layoutId, revisionId, cancellable);
            return latest?.json ?? null;
        });
        if (stale) {
            return stale;
        }

        throw new LayoutUnavailableError(layoutId, revisionId, reasons, downloadError);
    }

    /** Cancels requests in flight. The service can still be used afterwards. */
    cancel(): void {
        this.cancellable.cancel();
        this.cancellable = new Gio.Cancellable();
    }

    destroy(): void {
        this.cancellable.cancel();
        this.api.destroy();
    }

    /** Returns why it could not be saved, or null. A folder that cannot be written must not hide a layout we already have. */
    private async store(layoutId: string, revisionId: string, json: unknown, cancellable: Gio.Cancellable): Promise<string | null> {
        try {
            await this.cache.write(layoutId, revisionId, json, cancellable);
            return null;
        } catch (e) {
            if (isCancelled(e)) {
                throw e;
            }
            return errorMessage(e);
        }
    }
}
