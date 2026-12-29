import { REPORT_SIZE } from './types.js';

/**
 * Commands the host may send (`Oryx_Command_Code` in the firmware). There are no others on purpose:
 * the only thing this app changes is the active layer, which the keyboard does not save. Never RGB or LEDs.
 */
export const CMD_GET_FW_VERSION = 0x00;
export const CMD_PAIRING_INIT = 0x01;
/** It needs pairing. See `moveToLayer()`. */
export const CMD_SET_LAYER = 0x04;
export const CMD_GET_PROTOCOL_VERSION = 0xfe;

export type OryxCommand =
    | typeof CMD_GET_FW_VERSION
    | typeof CMD_PAIRING_INIT
    | typeof CMD_SET_LAYER
    | typeof CMD_GET_PROTOCOL_VERSION;

/** The first one that says the active layer when it is paired, and not only when it changes. */
export const LAYER_ON_PAIRING_PROTOCOL = 6;

/** Protocol versions this app has been tested against. */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly number[] = [4, 5, 6];

/**
 * Builds a report ready to be written to a hidraw device: a leading report id (0, the
 * interface does not use numbered reports) followed by the 32-byte report.
 */
export function buildCommand(command: OryxCommand, ...params: number[]): Uint8Array {
    if (params.length > REPORT_SIZE - 1) {
        throw new RangeError(`Too many parameters for a ${REPORT_SIZE}-byte report`);
    }
    const buffer = new Uint8Array(REPORT_SIZE + 1);
    buffer.set([0, command, ...params]);
    return buffer;
}

/** Turns a layer on to stay, and the others off. The keyboard answers with its active layer. */
export function moveToLayer(layer: number): Uint8Array {
    if (!Number.isInteger(layer) || layer < 0 || layer > 0xff) {
        throw new RangeError(`There is no layer ${layer}`);
    }
    return buildCommand(CMD_SET_LAYER, 1, layer);
}
