/** Presentation only. Preserve acronyms and the master record used for matching. */
export function activityLabel(name: string) {
  return name.replace(/(^|[\s/-])(\p{Ll})/gu, (part) =>
    part.toLocaleUpperCase("id-ID"),
  );
}
