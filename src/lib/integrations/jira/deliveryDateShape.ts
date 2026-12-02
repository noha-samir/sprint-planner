export const DELIVERY_DATE_SHAPES = ["iso", "d-mon-y", "mon-d-y", "dmy", "mdy"] as const;

export type DeliveryDateShape = (typeof DELIVERY_DATE_SHAPES)[number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Whether a stored choice is one of the release-date shapes.
 * @param value - Raw value from the page or the export request.
 */
export const isDeliveryDateShape = (value: string | null | undefined): value is DeliveryDateShape =>
  DELIVERY_DATE_SHAPES.includes(value as DeliveryDateShape);

/**
 * Write a release day in the chosen shape. The calendar day is the first ten characters, so a time zone does not move it.
 * @param value - ISO timestamp or yyyy-MM-dd. Empty stays -.
 * @param shape - How the day should be written.
 */
export const formatDeliveryDate = (value: string | null | undefined, shape: DeliveryDateShape): string => {
  if (!value) return "-";
  const day = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const year = match[1] ?? "";
  const month = match[2] ?? "";
  const date = match[3] ?? "";
  const monthName = MONTHS[Number(month) - 1] ?? month;
  if (shape === "d-mon-y") return `${date} ${monthName} ${year}`;
  if (shape === "mon-d-y") return `${monthName} ${date}, ${year}`;
  if (shape === "dmy") return `${date}/${month}/${year}`;
  if (shape === "mdy") return `${month}/${date}/${year}`;
  return day;
};
