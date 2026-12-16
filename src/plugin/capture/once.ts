export const once = <Args extends ReadonlyArray<unknown>>(
    action: (...args: Args) => void
): ((...args: Args) => void) => {
    let done = false;

    return (...args: Args) => {
        if (done) return;
        done = true;
        action(...args);
    };
};
