import test from "node:test";
import assert from "node:assert/strict";

import {
  extractUserTextFromMessage,
  hasVoiceMessage,
  hasVoiceWithoutTranscript,
} from "../scripts/inbound-message-text.mjs";

test("extractUserTextFromMessage reads plain text items", () => {
  const text = extractUserTextFromMessage({
    item_list: [
      {
        type: 1,
        text_item: {
          text: "请汇总 1、2、3 号任务",
        },
      },
    ],
  });

  assert.equal(text, "请汇总 1、2、3 号任务");
});

test("extractUserTextFromMessage ignores voice transcription text", () => {
  const text = extractUserTextFromMessage({
    item_list: [
      {
        type: 34,
        voice_item: {
          text: "将1号、2号、3号任务的结果汇总成一份Word文档",
        },
      },
    ],
  });

  assert.equal(text, "");
});

test("hasVoiceWithoutTranscript detects voice items missing transcription", () => {
  assert.equal(
    hasVoiceWithoutTranscript({
      item_list: [
        {
          type: 34,
          voice_item: {
            media: {
              encrypt_query_param: "abc",
            },
          },
        },
      ],
    }),
    true,
  );

  assert.equal(
    hasVoiceWithoutTranscript({
      item_list: [
        {
          type: 34,
          voice_item: {
            text: "有转写",
          },
        },
      ],
    }),
    false,
  );
});

test("hasVoiceMessage detects any voice item regardless of transcription", () => {
  assert.equal(
    hasVoiceMessage({
      item_list: [
        {
          type: 34,
          voice_item: {
            text: "有转写",
          },
        },
      ],
    }),
    true,
  );

  assert.equal(
    hasVoiceMessage({
      item_list: [
        {
          type: 34,
          voice_item: {
            media: {
              encrypt_query_param: "abc",
            },
          },
        },
      ],
    }),
    true,
  );

  assert.equal(
    hasVoiceMessage({
      item_list: [
        {
          type: 1,
          text_item: {
            text: "普通文本",
          },
        },
      ],
    }),
    false,
  );
});
