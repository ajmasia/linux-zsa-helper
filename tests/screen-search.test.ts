import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ScreenSearch } from '../src/core/overlay/screen-search.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
    const asked: boolean[] = [];
    const found: (string | null)[] = [];
    const search = new ScreenSearch(
        { schedule: (callback, delayMs) => setTimeout(callback, delayMs), cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
        asking => asked.push(asking),
    );
    return { search, asked, found, start: () => search.start(connector => found.push(connector)) };
}

it('tells the screen once, and stops asking', () => {
    const { search, asked, found, start } = setup();
    start();
    expect(search.searching).toBe(true);
    search.answer('DP-1');
    search.answer('DP-2');
    vi.advanceTimersByTime(1000);
    expect(found).toEqual(['DP-1']);
    expect(asked).toEqual([true, false]);
    expect(search.searching).toBe(false);
});

it('does not wait for ever for a desktop that does not tell it', () => {
    const { asked, found, start } = setup();
    start();
    vi.advanceTimersByTime(199);
    expect(found).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(found).toEqual([null]);
    expect(asked).toEqual([true, false]);
});

it('tells nothing once it is cancelled, and can search again', () => {
    const { search, found, start } = setup();
    start();
    search.cancel();
    search.answer('DP-1');
    vi.advanceTimersByTime(1000);
    expect(found).toEqual([]);
    start();
    search.answer('DP-2');
    expect(found).toEqual(['DP-2']);
});
