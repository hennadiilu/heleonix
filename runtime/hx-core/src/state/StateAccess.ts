import type { FQComponentName, IBindingExpression } from "@heleonix/hx-language"
import { joinFQPropertyName } from "@heleonix/hx-language"
import type { IState } from "./IState"
import type { IBinder } from "../bindings/IBinder"
import type { MaybePromise } from "../common/MaybePromise"
import type { Component } from "../components/Component"
import type { InterestNode } from "./InterestNode"
import type { StateChangedHandler } from "./StateChangedHandler"
import type { StateEmittedHandler } from "./StateEmittedHandler"
import type { NodeWatcher } from "./NodeWatcher"
import type { StateHandle } from "./StateHandle"
import type { StateScope } from "./StateScope"
import { StateManager } from "./StateManager"
import { Binder } from "../bindings/Binder"

const pathWatchers = new WeakMap<NodeWatcher, StateChangedHandler>()

function readPathWatcher(watcher: NodeWatcher): StateChangedHandler {
  let handler = pathWatchers.get(watcher)

  if (!handler) {
    handler = (fqPropertyName, newValue, oldValue) => watcher.applyNodeChange(fqPropertyName, newValue, oldValue)
    pathWatchers.set(watcher, handler)
  }

  return handler
}

function readName(scope: StateScope): FQComponentName {
  return scope === undefined ? "" : typeof scope === "string" ? scope : scope.fqName
}

// The root a component holds from when it is first reached until it is
// destroyed; one destroyed already opens none.
function findRoot(state: IState, scope: StateScope): InterestNode | undefined {
  if (scope === undefined || typeof scope === "string" || !(state instanceof StateManager)) {
    return undefined
  }

  let root = scope["_stateRoot"]

  if (root === undefined && !scope["_isDestroyed"]) {
    root = state.openRoot(scope.fqName)
    scope["_stateRoot"] = root
  }

  return root
}

// How the built-in components reach the paths of state they bind, watch and
// read: at their nodes when the state and binder are the application's own, so
// no name is joined or looked up - below the root a component holds, for a path
// read in it; at their paths in any other.
export class StateAccess {
  // A handle opened is to be given interest right away - watched, bound or
  // listened to - or its node is pruned again.
  public static open(state: IState, scope: StateScope, path: string): StateHandle {
    if (!(state instanceof StateManager)) {
      return joinFQPropertyName(readName(scope), path)
    }

    const root = findRoot(state, scope)

    return root ? state.openNodeIn(root, path) : state.openNode(readName(scope), path)
  }

  // Another path of the component a handle is a path of, opened below the root
  // the handle stands under, with no name looked up.
  public static openBeside(state: IState, handle: StateHandle, scope: StateScope, path: string): StateHandle {
    if (typeof handle === "string" || !(state instanceof StateManager)) {
      return StateAccess.open(state, scope, path)
    }

    let root = handle

    while (root.parent !== null) {
      root = root.parent
    }

    return state.openNodeIn(root, path)
  }

  // An existing handle, or `undefined` when nothing is interested in the path.
  public static find(state: IState, scope: StateScope, path: string): StateHandle | undefined {
    if (!(state instanceof StateManager)) {
      return joinFQPropertyName(readName(scope), path)
    }

    const root = findRoot(state, scope)

    return root ? state.findNodeIn(root, path) : state.findInterestNodeAt(readName(scope), path)
  }

  public static read(state: IState, scope: StateScope, path: string): unknown {
    if (!(state instanceof StateManager)) {
      return state.getValue(joinFQPropertyName(readName(scope), path))
    }

    const root = findRoot(state, scope)

    return root ? state.readIn(root, path) : state.readAt(readName(scope), path)
  }

  // The root a component holds its paths at, in the application's own state.
  public static findRoot(state: IState, component: Component): InterestNode | undefined {
    return findRoot(state, component)
  }

  // Whether paths of a component can stand for other nodes: in the
  // application's own state, bound by its own binder.
  public static canAlias(context: { readonly state: IState; readonly binder: IBinder }): boolean {
    return context.state instanceof StateManager && context.binder instanceof Binder
  }

  // The properties of the component a handle is a path of, standing for the
  // nodes given until set again: read, written, watched and bound there.
  public static setAliases(
    state: IState,
    handle: StateHandle,
    aliases: ReadonlyMap<string, StateHandle> | undefined,
  ): void {
    if (typeof handle === "string" || !(state instanceof StateManager)) {
      return
    }

    let root = handle

    while (root.parent !== null) {
      root = root.parent
    }

    state.setAliases(root, aliases as ReadonlyMap<string, InterestNode> | undefined)
  }

  // Lets go of the root a destroyed component held.
  public static close(state: IState, component: Component): void {
    const root = component["_stateRoot"]

    if (root !== undefined) {
      component["_stateRoot"] = undefined
      ;(state as StateManager).closeRoot(root)
    }
  }

  public static readHandle(state: IState, handle: StateHandle): unknown {
    return typeof handle === "string" ? state.getValue(handle) : (state as StateManager).readNode(handle)
  }

  // A path holding a value written to it, kept while nothing else reads it.
  public static retain(state: IState, handle: StateHandle): void {
    if (typeof handle !== "string") {
      ;(state as StateManager).retainNode(handle)
    }
  }

  public static release(state: IState, handle: StateHandle): void {
    if (typeof handle !== "string") {
      ;(state as StateManager).releaseNode(handle)
    }
  }

  public static write(state: IState, handle: StateHandle, value: unknown): void {
    if (typeof handle === "string") {
      state.setValue(handle, value)
    } else {
      ;(state as StateManager).writeNode(handle, value)
    }
  }

  public static watch(state: IState, handle: StateHandle, watcher: NodeWatcher | StateChangedHandler): void {
    if (typeof handle === "string") {
      state.changed.on(handle, typeof watcher === "function" ? watcher : readPathWatcher(watcher))
    } else {
      ;(state as StateManager).watchNode(handle, watcher)
    }
  }

  public static unwatch(state: IState, handle: StateHandle, watcher: NodeWatcher | StateChangedHandler): void {
    if (typeof handle === "string") {
      state.changed.off(handle, typeof watcher === "function" ? watcher : readPathWatcher(watcher))
    } else {
      ;(state as StateManager).unwatchNode(handle, watcher)
    }
  }

  public static listen(state: IState, handle: StateHandle, listener: StateEmittedHandler): void {
    if (typeof handle === "string") {
      state.emitted.on(handle, listener)
    } else {
      ;(state as StateManager).listenNode(handle, listener)
    }
  }

  public static unlisten(state: IState, handle: StateHandle, listener: StateEmittedHandler): void {
    if (typeof handle === "string") {
      state.emitted.off(handle, listener)
    } else {
      ;(state as StateManager).unlistenNode(handle, listener)
    }
  }

  // The binding's paths are read in `scope`, below the root it holds.
  public static bind(
    context: { readonly state: IState; readonly binder: IBinder },
    handle: StateHandle,
    binding: IBindingExpression,
    scope: StateScope,
  ): MaybePromise<void> {
    const binder = context.binder

    if (typeof handle !== "string" && binder instanceof Binder) {
      return binder.bindNode(handle, binding, readName(scope), findRoot(context.state, scope))
    }

    return binder.bind(StateAccess.formatPath(handle), binding, readName(scope))
  }

  public static unbind(
    context: { readonly state: IState; readonly binder: IBinder },
    handle: StateHandle,
    scope: StateScope,
  ): void {
    const binder = context.binder

    if (typeof handle !== "string" && binder instanceof Binder) {
      binder.unbindNode(handle, readName(scope))
    } else {
      binder.unbind(StateAccess.formatPath(handle), readName(scope))
    }
  }

  // As `Binder.resolveConstant` - `Binder.VARYING` where the binder is not the
  // application's own.
  public static resolveConstant(
    context: { readonly binder: IBinder },
    binding: IBindingExpression,
    scope: StateScope,
  ): MaybePromise<unknown> {
    const binder = context.binder

    return binder instanceof Binder ? binder.resolveConstant(binding, readName(scope)) : Binder.VARYING
  }

  public static rebind(
    context: { readonly state: IState; readonly binder: IBinder },
    handle: StateHandle,
    binding: IBindingExpression,
    scope: StateScope,
  ): MaybePromise<void> {
    const binder = context.binder

    if (typeof handle !== "string" && binder instanceof Binder) {
      return binder.rebindNode(handle, binding, readName(scope), findRoot(context.state, scope))
    }

    return binder.rebind(StateAccess.formatPath(handle), binding, readName(scope))
  }

  // A path bound in `owner`, opened as it is bound.
  public static bindAt(
    context: { readonly state: IState; readonly binder: IBinder },
    owner: StateScope,
    path: string,
    binding: IBindingExpression,
    scope: StateScope,
  ): MaybePromise<void> {
    return StateAccess.bind(context, StateAccess.open(context.state, owner, path), binding, scope)
  }

  public static unbindAt(
    context: { readonly state: IState; readonly binder: IBinder },
    owner: StateScope,
    path: string,
    scope: StateScope,
  ): void {
    const handle = StateAccess.find(context.state, owner, path)

    if (handle !== undefined) {
      StateAccess.unbind(context, handle, scope)
    }
  }

  public static rebindAt(
    context: { readonly state: IState; readonly binder: IBinder },
    owner: StateScope,
    path: string,
    binding: IBindingExpression,
    scope: StateScope,
  ): MaybePromise<void> {
    const handle = StateAccess.find(context.state, owner, path) ?? StateAccess.open(context.state, owner, path)

    return StateAccess.rebind(context, handle, binding, scope)
  }

  private static formatPath(handle: StateHandle): string {
    return typeof handle === "string" ? handle : StateManager.formatPath(handle)
  }
}
