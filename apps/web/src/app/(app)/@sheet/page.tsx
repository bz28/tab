/**
 * No sheet. A slot keeps showing its last page on a soft navigation unless the
 * new address matches something in it, so every screen in (app) has a match
 * here (this page and its re-exports below) and leaving a sheet closes it.
 */
export default function NoSheet() {
  return null;
}
