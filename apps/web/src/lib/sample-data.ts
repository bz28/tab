/**
 * A small slice of the made-up December, typed, for screens built before the
 * real data arrives. Fake data only. Accounts already come from the database
 * (PR 5); the rest is swapped for it as each screen gets real data.
 */
export type SamplePerson = { id: string; name: string };

export const samplePeople: readonly SamplePerson[] = [
  { id: "person_alex", name: "Alex" },
  { id: "person_sam", name: "Sam" },
  { id: "person_jordan", name: "Jordan" },
];
