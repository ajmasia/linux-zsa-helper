import { Emitter } from '../core/emitter.js';
import type { KeyboardStatus, LayoutStatus } from '../core/status.js';
import { errorMessage, isCancelled } from '../lib/errors.js';
import { LayoutService, LayoutUnavailableError } from './layout-service.js';

/** Keeps the layout flashed on the keyboard at hand, following the firmware the keyboard reports. */
export class LayoutMonitor extends Emitter<{ status: LayoutStatus }> {
    private current: LayoutStatus = { state: 'none' };
    /** Firmware the current status is about, e.g. `aOa9o/nlzDl9`. */
    private firmware: string | null = null;
    private request = 0;
    /** The network came back during a request, which may have started without it. */
    private retryAfterLoading = false;

    constructor(private readonly service = new LayoutService()) {
        super();
    }

    get status(): LayoutStatus {
        return this.current;
    }

    /** Loads the layout when the keyboard reports another one, or the one in use is not the right one. */
    follow({ firmware, oryxFirmware }: KeyboardStatus): void {
        if (firmware === null || firmware === this.firmware) {
            // While the keyboard is away its layout stays: it is most likely the same when it returns.
            return;
        }
        this.firmware = firmware;
        this.service.cancel();
        this.request++;
        if (oryxFirmware) {
            void this.load(null, false);
        } else {
            this.setStatus({ state: 'none' });
        }
    }

    /** Downloads the layout again. */
    refresh(): void {
        if (this.current.state === 'loaded' || this.current.state === 'failed') {
            void this.load(this.current.state === 'loaded' ? this.current.layout : null, true);
        }
    }

    /** The network is back: tries again what could not be downloaded. */
    retry(): void {
        const { current } = this;
        if (current.state === 'loading') {
            this.retryAfterLoading = true;
            return;
        }
        // Keymapp's copy is the right revision, but it does not tell the Navigators.
        const fallback = current.state === 'loaded' && (current.refreshFailed || current.source === 'stale-cache' || current.source === 'keymapp');
        if (current.state === 'failed' || fallback) {
            this.refresh();
        }
    }

    stop(): void {
        this.request++;
        this.service.destroy();
    }

    private async load(shown: Extract<LayoutStatus, { state: 'loading' }>['layout'], forceRefresh: boolean): Promise<void> {
        const [layoutId, revisionId] = this.firmware!.split('/') as [string, string];
        const request = ++this.request;
        this.retryAfterLoading = false;
        this.setStatus({ state: 'loading', layout: shown });
        let status: LayoutStatus;
        try {
            const { layout, source, notSaved } = await this.service.get(layoutId, revisionId, { forceRefresh });
            status = { state: 'loaded', layout, source, refreshFailed: forceRefresh && source !== 'oryx-api', notSaved };
        } catch (e) {
            if (isCancelled(e)) {
                return;
            }
            status = { state: 'failed', reasons: e instanceof LayoutUnavailableError ? e.reasons : [errorMessage(e)] };
        }
        if (request === this.request) {
            this.setStatus(status);
            if (this.retryAfterLoading) {
                this.retry();
            }
        }
    }

    private setStatus(status: LayoutStatus): void {
        this.current = status;
        this.emit('status', status);
    }
}
