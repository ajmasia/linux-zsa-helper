/** The layers that never show the overlay on their own, by the id of their Oryx layout. */
export type QuietLayers = Readonly<Record<string, readonly number[]>>;

export function isQuiet(quiet: QuietLayers, layoutId: string, layer: number): boolean {
    return Object.hasOwn(quiet, layoutId) && quiet[layoutId]!.includes(layer);
}

/** A copy with one layer changed. Layouts with nothing to keep go away. */
export function withQuietLayer(quiet: QuietLayers, layoutId: string, layer: number, isQuietNow: boolean): Record<string, number[]> {
    const layers = new Set(Object.hasOwn(quiet, layoutId) ? quiet[layoutId] : []);
    if (isQuietNow) {
        layers.add(layer);
    } else {
        layers.delete(layer);
    }
    const others = Object.entries(quiet).filter(([id]) => id !== layoutId);
    const changed: [string, number[]][] = layers.size > 0 ? [[layoutId, [...layers].sort((a, b) => a - b)]] : [];
    return Object.fromEntries([...others.map(([id, list]): [string, number[]] => [id, [...list]]), ...changed]);
}
