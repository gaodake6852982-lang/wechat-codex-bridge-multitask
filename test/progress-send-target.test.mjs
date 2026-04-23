import test from "node:test";
import assert from "node:assert/strict";

import { hasProgressDeliveryTarget } from "../scripts/progress-send-target.mjs";

test("hasProgressDeliveryTarget accepts context-token delivery", () => {
  assert.equal(
    hasProgressDeliveryTarget({
      contextToken: "ctx-1",
      sessionId: "",
      fromUserId: "",
    }),
    true,
  );
});

test("hasProgressDeliveryTarget accepts session fallback delivery", () => {
  assert.equal(
    hasProgressDeliveryTarget({
      contextToken: "",
      sessionId: "session-1",
      fromUserId: "bot-1",
    }),
    true,
  );
});

test("hasProgressDeliveryTarget rejects missing context and session fallback", () => {
  assert.equal(
    hasProgressDeliveryTarget({
      contextToken: "",
      sessionId: "",
      fromUserId: "bot-1",
    }),
    false,
  );
});
