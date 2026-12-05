import { describe, expect, it } from "vitest";
import { isJpegFrame, parseDeviceAuthorization, parseDeviceMessage } from "../../src/modules/devices/device.protocol";
import { resolveEventDate } from "../../src/modules/notifications/notification.service";

const DEVICE_ID = "d8d78f62-db97-409d-ac5f-387618d18a2c";

describe("protocole device", () => {
  it("lit l'en-tête Authorization: Device <id>:<secret>", () => {
    expect(parseDeviceAuthorization(`Device ${DEVICE_ID}:${"s".repeat(43)}`)).toEqual({
      deviceId: DEVICE_ID,
      secret: "s".repeat(43),
    });
    expect(parseDeviceAuthorization(`Bearer abc`)).toBeNull();
    expect(parseDeviceAuthorization(undefined)).toBeNull();
  });

  it("accepte les messages connus et ignore le reste", () => {
    expect(parseDeviceMessage('{"type":"motion","ts":1}')).toEqual({ type: "motion", ts: 1 });
    expect(parseDeviceMessage('{"type":"evil"}')).toBeNull();
    expect(parseDeviceMessage("not json")).toBeNull();
  });

  it("reconnaît une image JPEG", () => {
    expect(isJpegFrame(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe(true);
    expect(isJpegFrame(Buffer.from("hello world"))).toBe(false);
  });

  it("garde l'heure de la caméra si elle est plausible, sinon celle du serveur", () => {
    const now = Date.UTC(2026, 11, 25);
    expect(resolveEventDate(now / 1000 - 60, now).getTime()).toBe(now - 60_000);
    expect(resolveEventDate(0, now).getTime()).toBe(now);
    expect(resolveEventDate("x", now).getTime()).toBe(now);
  });
});
