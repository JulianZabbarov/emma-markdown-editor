import { test } from "node:test";
import assert from "node:assert/strict";
import { undoShortcut, type ShortcutKey } from "../src/editor/undo";

/** A key press with no modifier keys, changed by `parts`. */
const press = (parts: Partial<ShortcutKey>): ShortcutKey => ({
  key: "",
  keyCode: 0,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...parts,
});

test("Cmd+Z undoes on a Mac, with an English and a German keyboard", () => {
  // On both layouts, the key labelled Z gives key "z" and key code 90.
  assert.equal(undoShortcut(press({ key: "z", keyCode: 90, metaKey: true }), true), "undo");
  // With Shift, the key is the capital letter.
  assert.equal(undoShortcut(press({ key: "Z", keyCode: 90, metaKey: true, shiftKey: true }), true), "redo");
});

test("On a German keyboard, the key in the place of the English Z is Y and redoes", () => {
  // The German Y sits where the English Z is (code KeyZ), but the letter on the key decides.
  assert.equal(undoShortcut(press({ key: "y", keyCode: 89, metaKey: true }), true), "redo");
});

test("Ctrl is the undo key on Windows and Linux, and not on a Mac", () => {
  assert.equal(undoShortcut(press({ key: "z", keyCode: 90, ctrlKey: true }), false), "undo");
  assert.equal(undoShortcut(press({ key: "y", keyCode: 89, ctrlKey: true }), false), "redo");
  assert.equal(undoShortcut(press({ key: "z", keyCode: 90, ctrlKey: true }), true), null);
  assert.equal(undoShortcut(press({ key: "z", keyCode: 90, metaKey: true }), false), null);
});

test("Other key presses are not undo or redo", () => {
  assert.equal(undoShortcut(press({ key: "z", keyCode: 90 }), true), null);
  assert.equal(undoShortcut(press({ key: "Ω", keyCode: 90, metaKey: true, altKey: true }), true), null);
  assert.equal(undoShortcut(press({ key: "Y", keyCode: 89, metaKey: true, shiftKey: true }), true), null);
  assert.equal(undoShortcut(press({ key: "c", keyCode: 67, metaKey: true }), true), null);
});

test("On a layout without Latin letters, the key code gives the letter", () => {
  assert.equal(undoShortcut(press({ key: "я", keyCode: 90, metaKey: true }), true), "undo");
});
