import test from "node:test";
import assert from "node:assert/strict";

import {
  createProgressDeliveryState,
  markProgressTextBlocked,
  markProgressTextSent,
  resetProgressDeliveryState,
  shouldSendProgressText,
} from "../scripts/progress-delivery-policy.mjs";

test("automatic progress is throttled to kickoff, generation, and terminal milestones", () => {
  const state = createProgressDeliveryState();

  assert.equal(shouldSendProgressText(state, "skill_detected"), true);

  markProgressTextSent(state, "skill_detected");

  assert.equal(shouldSendProgressText(state, "reading_attachment"), false);
  assert.equal(shouldSendProgressText(state, "researching"), false);
  assert.equal(shouldSendProgressText(state, "plan_update"), false);
  assert.equal(shouldSendProgressText(state, "gongwen_layout"), false);
  assert.equal(shouldSendProgressText(state, "exporting_result"), false);
  assert.equal(shouldSendProgressText(state, "generating_result"), true);
  assert.equal(shouldSendProgressText(state, "completed_with_file"), true);
  assert.equal(shouldSendProgressText(state, "heartbeat"), false);
  assert.equal(shouldSendProgressText(state, "executing"), false);
  assert.equal(shouldSendProgressText(state, "skill_detected"), false);
});

test("blocking progress text after a context failure still preserves terminal notices", () => {
  const state = createProgressDeliveryState();

  markProgressTextBlocked(state);

  assert.equal(shouldSendProgressText(state, "skill_detected"), false);
  assert.equal(shouldSendProgressText(state, "generating_result"), false);
  assert.equal(shouldSendProgressText(state, "heartbeat"), false);
  assert.equal(shouldSendProgressText(state, "uploading_result"), false);
  assert.equal(shouldSendProgressText(state, "failed"), true);
  assert.equal(shouldSendProgressText(state, "completed_with_file"), true);
});

test("resetProgressDeliveryState re-enables kickoff text for the next turn", () => {
  const state = createProgressDeliveryState();

  markProgressTextSent(state, "received");
  markProgressTextBlocked(state);
  resetProgressDeliveryState(state);

  assert.equal(shouldSendProgressText(state, "received"), true);
  assert.equal(shouldSendProgressText(state, "skill_detected"), true);
});
