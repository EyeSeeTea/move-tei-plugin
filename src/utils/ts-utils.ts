export type NonEmptyArray<T> = readonly [T, ...T[]];

export const isNonEmpty = <T>(items: ReadonlyArray<T>): items is NonEmptyArray<T> =>
    items.length > 0;

export const mapNonEmpty = <T, U>(
    items: NonEmptyArray<T>,
    map: (item: T) => U
): NonEmptyArray<U> => [map(items[0]), ...items.slice(1).map(map)];
