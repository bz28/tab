import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { OwedLines } from "./caught-up";

const text = (html: string) => html.replace(/<[^>]+>/g, "");

test("All caught up names each friend with their own balance, never the net total", () => {
  const html = text(
    renderToStaticMarkup(
      <OwedLines
        total={8000}
        people={[
          { person: "a", name: "Alex Chen", owesYou: 10000 },
          { person: "s", name: "Sam Park", owesYou: -2000 },
        ]}
      />,
    ),
  );
  expect(html).toContain("Owed to you today: $80.00");
  expect(html).toContain("Alex owes you $100.00");
  expect(html).toContain("You owe Sam $20.00");
  expect(html).not.toContain("Alex owes you $80");
});

test("someone owing you is never 'no one owes you', even when the net is zero or less", () => {
  const html = text(
    renderToStaticMarkup(
      <OwedLines
        total={-2000}
        people={[
          { person: "a", name: "Alex Chen", owesYou: 1000 },
          { person: "s", name: "Sam Park", owesYou: -3000 },
        ]}
      />,
    ),
  );
  expect(html).not.toContain("No one owes you anything");
  expect(html).toContain("Alex owes you $10.00");
  expect(text(renderToStaticMarkup(<OwedLines total={0} people={[{ person: "a", name: "Alex", owesYou: 0 }]} />))).toBe("No one owes you anything.");
});
