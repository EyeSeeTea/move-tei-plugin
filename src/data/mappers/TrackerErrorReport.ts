export type TrackerErrorReport = Readonly<{
    errorCode: string;
    message: string;
    trackerType: string;
    uid: string;
}>;
