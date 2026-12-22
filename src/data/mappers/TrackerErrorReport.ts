import { Codec, GetType, array, optional, string } from "purify-ts";

const trackerErrorReportCodec = Codec.interface({
    errorCode: string,
    message: string,
    trackerType: string,
    uid: string,
});

export type TrackerErrorReport = Readonly<GetType<typeof trackerErrorReportCodec>>;

/** The body of a synchronous /tracker import, the same on 200 and on 409. */
export const trackerImportReportCodec = Codec.interface({
    status: optional(string),
    validationReport: optional(
        Codec.interface({ errorReports: optional(array(trackerErrorReportCodec)) })
    ),
});
