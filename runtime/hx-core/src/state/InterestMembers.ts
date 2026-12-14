// One member stands alone, a few are kept in an array replaced whenever they
// change - so one told of a change sees the members as they were - and many in
// a set, kept from then on.
export type InterestMembers<T> = T | readonly T[] | Set<T>
