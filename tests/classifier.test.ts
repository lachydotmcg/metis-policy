import assert from "node:assert/strict";
import test from "node:test";
import { classifyPrompt } from "../src/classify/classifier.js";

test("classifies the first policy task families deterministically", () => {
  assert.equal(classifyPrompt("Summarise this document into five bullets.").task_type, "summarisation");
  assert.equal(classifyPrompt("Fix this TypeScript bug in the API handler.").task_type, "coding");
  assert.equal(classifyPrompt("Design a polished responsive React dashboard UI.").task_type, "frontend_design");
  assert.equal(classifyPrompt("Read this long document and compare the whole transcript.").task_type, "long_context");
  assert.equal(classifyPrompt("This contains a private API key and medical record.").task_type, "private_sensitive");
  assert.equal(classifyPrompt("What should I work on today?").task_type, "general_chat");
});

test("length alone can classify long-context work", () => {
  const prompt = "a".repeat(26000);
  const classification = classifyPrompt(prompt);

  assert.equal(classification.task_type, "long_context");
  assert.ok(classification.estimated_tokens > 6000);
});
