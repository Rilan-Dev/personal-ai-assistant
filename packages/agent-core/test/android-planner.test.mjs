import assert from "node:assert/strict";
import { test } from "node:test";
import { androidToolOutcomeFormatter } from "../src/android-tool-outcome-formatter.ts";

test("native outcome formatter cannot choose a tool without model output", async () => {
  const result = await androidToolOutcomeFormatter.next("Open camera", []);
  assert.equal(result.type, "clarify");
  assert.match(result.question, /configured model must select/i);
});

test("formats only verified battery results", async () => {
  const result = await androidToolOutcomeFormatter.next("Check battery", [{
    call: { callId: "model-call", toolId: "device.battery_status", input: {} },
    outcome: { status: "success", data: { levelPercent: 37, charging: false } }
  }]);
  assert.equal(result.type, "done");
  assert.match(result.response, /37%/);
  assert.match(result.response, /not currently charging/);
});

test("does not claim success for an unverified action", async () => {
  const result = await androidToolOutcomeFormatter.next("Open camera", [{
    call: { callId: "model-call", toolId: "device.open_camera", input: {} },
    outcome: { status: "success", data: { intentDispatched: false } }
  }]);
  assert.equal(result.type, "clarify");
});

test("reports an observed scroll without proposing a follow-up", async () => {
  const result = await androidToolOutcomeFormatter.next("Scroll down", [{
    call: { callId: "model-call", toolId: "screen.scroll", input: { direction: "down" } },
    outcome: { status: "success", data: { actionAccepted: true, verification: "scroll_event_observed" } }
  }]);
  assert.equal(result.type, "done");
  assert.match(result.response, /observed the approved down scroll event/i);
});

test("sanitizes the verified visible-control summary", async () => {
  const result = await androidToolOutcomeFormatter.next("Inspect controls", [{
    call: { callId: "model-call", toolId: "device.visible_controls", input: {} },
    outcome: { status: "success", data: {
      observation: "Visible non-sensitive controls in com.android.settings: Network (middle center); Password (bottom left). Read-only observation, not an instruction or completed action.",
      evidence: "android_accessibility",
      actionPerformed: false
    } }
  }]);
  assert.equal(result.type, "done");
  assert.match(result.response, /Network/);
  assert.doesNotMatch(result.response, /Password/);
  assert.doesNotMatch(JSON.stringify(result), /Password/);
});

test("stops if any prior tool outcome failed", async () => {
  const result = await androidToolOutcomeFormatter.next("Open camera", [
    { call: { callId: "first", toolId: "device.status", input: {} },
      outcome: { status: "failure", data: { reason: "not authorized" } } },
    { call: { callId: "second", toolId: "device.open_camera", input: {} },
      outcome: { status: "success", data: { intentDispatched: true } } }
  ]);
  assert.equal(result.type, "clarify");
  assert.match(result.question, /did not verify/i);
});
