import type { IWebAnimation } from "../IWebAnimation"
import type { IWebDocument } from "../IWebDocument"
import type { WebScheduler } from "../WebScheduler"
import type { WebGateRegistry } from "./WebGateRegistry"
import { formatGateAttribute } from "./formatGateAttribute"

interface IPulse {
  // Asked for, and not committed yet.
  isPending: boolean

  // The attribute is on the node.
  isSet: boolean

  // Bumped by each committed pulse, so an end left over from an earlier pulse
  // does nothing.
  generation: number

  // What the latest pulse waits for; the next pulse restarts them.
  animations: readonly IWebAnimation[]
}

// The pulses of gates, by the node they are set on: a pulse belongs to the
// element, so a style re-applied meanwhile - its effects created anew - goes on
// with it. The attribute is set in a commit phase, the animations its rules
// start are read in the read phase right after it, once every write of that
// commit is done, and the attribute is removed in a commit phase after they end.
export class WebGatePulses<TNode> {
  private readonly document: IWebDocument<TNode>

  private readonly scheduler: WebScheduler

  private readonly gates: WebGateRegistry

  private readonly pulses = new WeakMap<object, Map<string, IPulse>>()

  public constructor(document: IWebDocument<TNode>, scheduler: WebScheduler, gates: WebGateRegistry) {
    this.document = document
    this.scheduler = scheduler
    this.gates = gates
  }

  public pulse(node: TNode, gate: string): void {
    const pulses = this.findPulses(node)
    const pulse = pulses.get(gate) ?? { isPending: false, isSet: false, generation: 0, animations: [] }

    pulses.set(gate, pulse)

    if (!pulse.isPending) {
      pulse.isPending = true

      this.scheduler.scheduleCommit(() => this.start(node, gate, pulse))
    }
  }

  private start(node: TNode, gate: string, pulse: IPulse): void {
    const isRepeat = pulse.isSet
    const generation = ++pulse.generation

    pulse.isPending = false
    pulse.isSet = true

    this.document.setAttribute(node, formatGateAttribute(gate), "")

    this.scheduler.scheduleRead(() => this.follow(node, gate, pulse, generation, isRepeat))
  }

  // A repeated pulse leaves the attribute set, so no animation starts anew: the
  // ones the previous pulse waited for - ended ones included - start over.
  private follow(node: TNode, gate: string, pulse: IPulse, generation: number, isRepeat: boolean): void {
    const animations = new Set(isRepeat ? pulse.animations : [])

    for (const animation of this.document.readAnimations(node)) {
      if (this.gates.isOwned(gate, animation)) {
        animations.add(animation)
      }
    }

    if (isRepeat) {
      for (const animation of animations) {
        animation.restart()
      }
    }

    pulse.animations = [...animations]

    const end = (): void => {
      if (generation === pulse.generation) {
        this.scheduler.scheduleCommit(() => this.end(node, gate, pulse, generation))
      }
    }

    if (pulse.animations.length === 0) {
      end()
    } else {
      void Promise.all(pulse.animations.map((animation) => animation.waitForEnd())).then(end, end)
    }
  }

  // A pulse asked for meanwhile keeps the attribute, to restart what it gates.
  private end(node: TNode, gate: string, pulse: IPulse, generation: number): void {
    if (generation === pulse.generation && !pulse.isPending) {
      this.findPulses(node).delete(gate)
      this.document.removeAttribute(node, formatGateAttribute(gate))
    }
  }

  private findPulses(node: TNode): Map<string, IPulse> {
    const key = node as unknown as object
    let pulses = this.pulses.get(key)

    if (!pulses) {
      pulses = new Map()
      this.pulses.set(key, pulses)
    }

    return pulses
  }
}
