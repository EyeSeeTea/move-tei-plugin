import d2I18n from "@dhis2/d2-i18n";

type Values = Readonly<Record<string, string | number>>;

/** React escapes text itself, so i18next's escaping would show "St. Mary's" as "St. Mary&#39;s". */
const i18n = {
    t: (key: string, values: Values = {}): string =>
        d2I18n.t(key, { ...values, interpolation: { escapeValue: false } }),
};

export default i18n;
