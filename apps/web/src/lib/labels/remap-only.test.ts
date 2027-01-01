import { describe, expect, test } from "vitest";

import { remapOnly, type LabelsEvent } from "./remap-only";

/** Whose labels are whose, read from history (`remapOnly`): the rows an older remap alone labeled (P47). */

const set = (rowId: string) => ({ rowId, had: false, has: true });
const edit = (rowId: string) => ({ rowId, had: true, has: true });
const clear = (rowId: string) => ({ rowId, had: true, has: false });
let n = 0;
const ev = (kind: string, rows: LabelsEvent["rows"], undoes?: string): LabelsEvent => ({ id: `e${++n}`, kind, rows, ...(undoes ? { undoes } : {}) });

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

  test("P47 an undo puts back whose they were: undoing your change gives the remap's back; undoing the undo, yours", () => {
    const remap = ev("mapBankCategory", [set("a")]);
    const yours = ev("setCategory", [edit("a")]);
    const undo = ev("undo", [edit("a")], yours.id);
    expect(remapOnly([remap, yours, undo])).toEqual(new Set(["a"]));
    const redo = ev("undo", [edit("a")], undo.id);
    expect(remapOnly([remap, yours, undo, redo])).toEqual(new Set());
  });

  test("P47 undoing Tab putting them back as is makes them yours, whatever merges come later", () => {
    const remap = ev("mapBankCategory", [set("a")]);
    const back = ev("backToAsIs", [clear("a")]);
    const undo = ev("undo", [set("a")], back.id);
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
