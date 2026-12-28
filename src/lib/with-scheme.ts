/** "zoom.us/j/123" → "https://zoom.us/j/123"; links that already have a scheme (https://, mailto:, tel:) stay as typed. */
export const withScheme = (link: string) => (!link || /^([a-z][a-z\d+.-]*:\/\/|mailto:|tel:)/i.test(link) ? link : `https://${link}`);
