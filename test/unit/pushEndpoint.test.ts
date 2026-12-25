import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "../../src/modules/push/push.schemas";

describe("isAllowedPushEndpoint", () => {
  it("accepte les services de notification des navigateurs", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc:def",
      "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
      "https://web.push.apple.com/QGx1",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
    ]) {
      expect(isAllowedPushEndpoint(endpoint), endpoint).toBe(true);
    }
  });

  it("refuse toute autre adresse (pas de requête du serveur vers une cible arbitraire)", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc", // pas https
      "https://fcm.googleapis.com.evil.fr/x", // faux domaine
      "https://127.0.0.1/x",
      "https://localhost:3000/admin",
      "https://evilpush.apple.com.attacker.net/",
      "pas une url",
    ]) {
      expect(isAllowedPushEndpoint(endpoint), endpoint).toBe(false);
    }
  });
});
