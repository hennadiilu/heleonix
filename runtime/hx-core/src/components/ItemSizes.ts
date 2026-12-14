// The sizes of a list's positions along its axis - one size for every item, or
// each item's as measured, an estimate standing in for those not measured yet -
// and where each position starts. A measured size is the item's, so it follows
// the item wherever the item moves.
export class ItemSizes {
  // By item: its identity as arranged, or - arranged without identities - its position.
  private measured = new Map<string, number>()

  // What tells the item at a position apart, when items are told apart.
  private identify: ((index: number) => string) | undefined

  private count = 0

  // How far each position's size is from the estimate, as a Fenwick tree; kept
  // only while sizes are measured.
  private extras = new Float64Array(1)

  private fixed: number | undefined

  private estimate: number

  public constructor(fixed: number | undefined, estimate: number) {
    this.fixed = fixed
    this.estimate = estimate
  }

  public get isFixed(): boolean {
    return this.fixed !== undefined
  }

  public configure(fixed: number | undefined, estimate: number): void {
    if (fixed !== this.fixed || estimate !== this.estimate) {
      this.fixed = fixed
      this.estimate = estimate
      this.measured.clear()
      this.buildExtras([])
    }
  }

  // The `count` positions stand for these items from now on - without identities,
  // each position for itself: a measured item keeps its size wherever it moved,
  // and one no longer there is forgotten. Positions are read only while measured
  // items are left to find.
  public arrange(count: number, identify: ((index: number) => string) | undefined): void {
    const measured = new Map<string, number>()
    const placed: [index: number, size: number][] = []

    if (identify && this.identify) {
      for (let index = 0; index < count && measured.size < this.measured.size; index++) {
        const identity = identify(index)
        const size = this.measured.get(identity)

        if (size !== undefined && !measured.has(identity)) {
          measured.set(identity, size)
          placed.push([index, size])
        }
      }
    } else if (!identify && !this.identify) {
      for (const [identity, size] of this.measured) {
        const index = Number(identity)

        if (index < count) {
          measured.set(identity, size)
          placed.push([index, size])
        }
      }
    }

    this.measured = measured
    this.identify = identify
    this.count = count
    this.buildExtras(placed)
  }

  // Whether the size changed; a list of one size for all measures nothing.
  public setSize(index: number, size: number): boolean {
    if (this.fixed !== undefined || index < 0 || index >= this.count) {
      return false
    }

    const identity = this.readIdentity(index)
    const known = this.measured.get(identity)

    if (known === size) {
      return false
    }

    this.measured.set(identity, size)
    this.addExtra(index, size - (known ?? this.estimate))

    return true
  }

  public readSize(index: number): number {
    return this.fixed ?? this.measured.get(this.readIdentity(index)) ?? this.estimate
  }

  public findOffset(index: number): number {
    if (this.fixed !== undefined) {
      return index * this.fixed
    }

    return index * this.estimate + this.sumExtras(Math.min(Math.max(index, 0), this.count))
  }

  // The position covering `offset`.
  public findIndex(offset: number): number {
    if (this.count === 0) {
      return 0
    }

    if (this.fixed !== undefined) {
      return Math.min(Math.max(Math.floor(offset / this.fixed), 0), this.count - 1)
    }

    let index = 0
    let start = 0

    for (let step = 1 << (31 - Math.clz32(this.count)); step > 0; step >>= 1) {
      const next = index + step

      if (next <= this.count) {
        const end = start + step * this.estimate + this.extras[next]

        if (end <= offset) {
          index = next
          start = end
        }
      }
    }

    return Math.min(index, this.count - 1)
  }

  private readIdentity(index: number): string {
    return this.identify?.(index) ?? String(index)
  }

  private buildExtras(placed: readonly (readonly [index: number, size: number])[]): void {
    if (this.fixed !== undefined) {
      this.extras = new Float64Array(1)

      return
    }

    const extras = this.extras.length === this.count + 1 ? this.extras.fill(0) : new Float64Array(this.count + 1)

    this.extras = extras

    for (const [index, size] of placed) {
      extras[index + 1] = size - this.estimate
    }

    for (let node = 1; node <= this.count; node++) {
      const parent = node + (node & -node)

      if (parent <= this.count) {
        extras[parent] += extras[node]
      }
    }
  }

  private addExtra(index: number, extra: number): void {
    for (let node = index + 1; node <= this.count; node += node & -node) {
      this.extras[node] += extra
    }
  }

  private sumExtras(count: number): number {
    let sum = 0

    for (let node = count; node > 0; node -= node & -node) {
      sum += this.extras[node]
    }

    return sum
  }
}
