import { describe, expect, test } from "vitest";

import { remapOnly, type LabelsEvent } from "./remap-only";

/** Whose labels are whose, read from history (`remapOnly`): the rows an older remap alone labeled (P47). */

const set = (rowId: string) => ({ rowId, had: false, has: true });
const edit = (rowId: string) => ({ rowId, had: true, has: true });
const clear = (rowId: string) => ({ rowId, had: true, has: false });
let n = 0;
const ev = (kind: string, rows: LabelsEvent["rows"]): LabelsEvent => ({ id: `e${++n}`, kind, rows });

describe("P47 remapOnly", () => {
  test("P47 labels only a remap, an archive or a merge wrote are a remap's; anything else you did makes them yours", () => {
    const events = [
      ev("mapBankCategory", [set("a"), set("b"), set("c")]),
      ev("archiveCategory", [set("d")]),
      ev("mergeCategory", [edit("a"), edit("d")]),
      ev("splitEven", [edit("b")]),
      ev("setCategory", [set("e")]),
      ev("mergeCategory", [edit("e")]),
    ];
    expect([...remapOnly(events)].sort()).toEqual(["a", "c", "d"]);
  });

  test("P47 any Undo makes the labels it puts back yours: undoing your change on a remap's labels, or a redo", () => {
    const remap = ev("mapBankCategory", [set("a")]);
    const yours = ev("setCategory", [edit("a")]);
    expect(remapOnly([remap, yours, ev("undo", [edit("a")])])).toEqual(new Set());
    expect(remapOnly([remap, yours, ev("undo", [edit("a")]), ev("undo", [edit("a")])])).toEqual(new Set());
  });

  test("P47 undoing Tab putting them back as is makes them yours, whatever merges come later", () => {
    const remap = ev("mapBankCategory", [set("a")]);
    const back = ev("backToAsIs", [clear("a")]);
    const undo = ev("undo", [set("a")]);
    expect(remapOnly([remap, back, undo, ev("mergeCategory", [edit("a")])])).toEqual(new Set());
  });

  test("P47 labels carried to a row's next version stay whose they were", () => {
    const remap = ev("mapBankCategory", [set("a")]);
    const yours = ev("splitEven", [set("x")]);
    const carry = ev("carryOver", [clear("a"), set("a2")]);
    const carryYours = ev("carryOver", [clear("x"), set("x2")]);
    const found = remapOnly([remap, yours, carry, carryYours]);
    expect(found.has("a2")).toBe(true);
    expect(found.has("x2")).toBe(false);
  });

  test("P47 labels with no history of how they got there are taken as yours", () => {
    expect(remapOnly([ev("mergeCategory", [edit("old")])])).toEqual(new Set());
  });
});
