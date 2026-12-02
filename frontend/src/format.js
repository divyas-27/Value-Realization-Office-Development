export function fmt(value, type) {
  const n = Number(value || 0).toLocaleString("en-IN");
  return type === "Intangible" ? `${n} hrs` : `₹${n}`;
}