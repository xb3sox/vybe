/**
 * Old accounts were named after the local part of their email. That is private, so it is
 * never shown (the match is exact: that is how the name was generated): callers get "" and render the translated "Vybe guest" label instead.
 */
export const publicName = (name: string, email: string) => {
  const trimmed = name.trim();
  const local = email.split("@")[0]?.trim() ?? "";

  return trimmed === "" || trimmed === local ? "" : trimmed;
};
