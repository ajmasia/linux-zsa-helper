/** A screen that the user can choose. */
export interface Screen {
    /** Where it is plugged in, such as `DP-1`. */
    connector: string;
    vendor: string;
    product: string;
    serial: string;
    /** As the settings of the desktop call it. */
    name: string;
}

export interface ConnectedScreen extends Screen {
    primary: boolean;
}

/**
 * The screens in use, from the answer of `GetCurrentState` of `org.gnome.Mutter.DisplayConfig`, unpacked:
 * `[serial, monitors, logicalMonitors, properties]`. The names are in `monitors`, which also has the ones that are off.
 */
export function screensFrom(state: unknown): ConnectedScreen[] {
    const [, monitors, logical] = list(state);
    const primary = new Map<unknown, boolean>();
    for (const monitor of list(logical)) {
        const [, , , , isPrimary, specs] = list(monitor);
        list(specs).forEach(spec => primary.set(list(spec)[0], isPrimary === true));
    }
    return list(monitors).flatMap(monitor => {
        const [spec, , properties] = list(monitor);
        const [connector, vendor, product, serial] = list(spec).map(String);
        if (!connector || !primary.has(connector)) {
            return [];
        }
        const name = String((properties as Record<string, unknown> | undefined)?.['display-name'] ?? connector);
        return [{ connector, vendor: vendor ?? '', product: product ?? '', serial: serial ?? '', name, primary: primary.get(connector)! }];
    });
}

/** The connector to use: the one of the main screen while the chosen one is not connected. */
export function connectorFor(chosen: Screen | null, connected: readonly ConnectedScreen[]): string | null {
    return (find(chosen, connected) ?? connected.find(({ primary }) => primary))?.connector ?? null;
}

export interface ScreenChoice {
    label: string;
    /** Null for the main one, whichever it is. */
    screen: Screen | null;
}

/** What the user can choose from, the place of what is chosen now, and whether that is not connected. */
export function screenChoices(chosen: Screen | null, connected: readonly ConnectedScreen[]): { choices: ScreenChoice[]; selected: number; missing: boolean } {
    const choices: ScreenChoice[] = [{ label: 'Main screen', screen: null }];
    for (const { primary: _primary, ...screen } of connected) {
        const repeated = connected.filter(({ name }) => name === screen.name).length > 1;
        choices.push({ label: repeated ? `${screen.name} (${screen.connector})` : screen.name, screen });
    }
    if (!chosen) {
        return { choices, selected: 0, missing: false };
    }
    const current = find(chosen, connected);
    if (!current) {
        choices.push({ label: `${chosen.name} (not connected)`, screen: chosen });
        return { choices, selected: choices.length - 1, missing: true };
    }
    return { choices, selected: 1 + connected.indexOf(current), missing: false };
}

/** By what it is and not by its connector, which only tells equal screens apart. */
function find(chosen: Screen | null, connected: readonly ConnectedScreen[]): ConnectedScreen | null {
    const same = connected.filter(({ vendor, product, serial }) => vendor === chosen?.vendor && product === chosen.product && serial === chosen.serial);
    return same.find(({ connector }) => connector === chosen?.connector) ?? same[0] ?? null;
}

function list(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}
