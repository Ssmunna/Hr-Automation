// Fixed-date Bangladesh public holidays only. Eid, Puja and other lunar/variable holidays
// are added by HR in the Holidays screen once the government list is published.
const FIXED = [
  ['02-21', 'Shaheed Day and International Mother Language Day'],
  ['03-26', 'Independence Day'],
  ['04-14', 'Pohela Boishakh'],
  ['05-01', 'May Day'],
  ['12-16', 'Victory Day'],
  ['12-25', 'Christmas Day'],
];

export const HOLIDAYS = [2026, 2027].flatMap((y) =>
  FIXED.map(([md, name]) => ({ date: `${y}-${md}`, name })),
);
