const KEY = "admission-portal:list";
const LIST = "/admission-portal/applications";

/** Remembers the filtered list for the Back button, instead of putting it in the application's address. */
export const rememberApplicationList = (url: string) => {
  try {
    sessionStorage.setItem(KEY, url);
  } catch {
    // Without storage, Back opens the unfiltered list.
  }
};

/** Only addresses inside the Admission portal are accepted. */
export const applicationListReturn = () => {
  try {
    const url = sessionStorage.getItem(KEY);
    return url && /^\/admission-portal(\/applications)?(\?|$)/.test(url) ? url : LIST;
  } catch {
    return LIST;
  }
};
