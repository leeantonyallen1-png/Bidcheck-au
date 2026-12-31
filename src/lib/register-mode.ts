export function registerMode(): "onepass" | "v21" {
  return process.env.REGISTER_MODE?.trim().toLowerCase() === "onepass" ? "onepass" : "v21";
}
