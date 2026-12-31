import type { Cue } from './lessonGuide'
import type { V8Step } from './v8Steps.ts'
import { assemblyStage } from './guidedAssemblies.ts'
import { v8Selection } from './guidedModels'
import { ed } from './store'
import { evaluate } from './variables.ts'

const open = (): Cue => ({
  targets: [ed.compact ? '[title="Items and properties"]' : '[title="Open sidebar"]'],
  text: ed.compact ? 'Open Items and properties with the layers icon.' : 'Open the sidebar to see Properties.',
})
const close = (): Cue => ({
  targets: ['[title="Close sidebar"]'],
  text: 'Close the sidebar to return to the toolkit.',
})
const recover = (): Cue => {
  if (ed.compact && ed.sideOpen) return close()
  if (!ed.past.length)
    return {
      targets: ['.coach [aria-label="Step hint"]'],
      text: 'Open Step hint and choose Restart in a copy to get the unfinished part. Your work stays saved.',
    }
  return {
    targets: ['[title="Undo"]'],
    text: 'Undo the last change or open Step hint to restart this step in a copy.',
  }
}

export function v8Cue(task: V8Step): Cue {
  const { variable, instruction } = assemblyStage(task)
  if (ed.panel === 'variables' && variable) {
    const row = ed.doc.parameters?.variables.findIndex((v) => v.name === variable.name) ?? -1
    return {
      targets: ['.dialog [aria-label="Expression ' + (row + 1) + '"]', '=Apply changes'],
      text: 'Enter ' + variable.goal + ' mm for ' + variable.name + ' and choose Apply changes.',
    }
  }
  if (ed.panel)
    return { targets: ['.dialog [title="Close"]'], text: 'Close this panel to return to the engine.' }
  if (variable && ed.sel && !ed.selectedBody) {
    const params = ed.doc.parameters
    const value = params && evaluate(params).values.get(variable.name.toLowerCase())
    if (value === undefined || value === variable.goal) return recover()
    if (!ed.sideOpen) return open()
    return { targets: ['.properties .formula-button'], text: instruction }
  }
  const { part, edit } = v8Selection(task)
  const f = ed.fs.find((f) => f.id === part)
  if (!f || (!edit && !variable)) {
    if (ed.compact && ed.sideOpen) return close()
    if (ed.future.some((doc) => doc.features.some((f) => f.id === part)))
      return { targets: ['[title="Redo"]'], text: 'Choose Redo to restore the unfinished part.' }
    return recover()
  }
  if (ed.sel?.id !== part || ed.selectedBody) {
    if (!ed.sideOpen) return open()
    return { targets: ['.entry[data-item-id="' + part + '"]'], text: 'Select ' + f.name + ' in Items.' }
  }
  if (!edit) return recover()
  const { field, goal } = edit
  if (field === 'h' || field === 'size') {
    if (ed.compact && ed.sideOpen) return close()
    const tool = field === 'h' ? 'Extrude' : 'Chamfer'
    const label = field === 'size' ? 'Chamfer' : f.op === 'cut' ? 'Depth' : 'Height'
    if (ed.tool !== tool.toLowerCase())
      return {
        targets: ['.toolbar [data-help-tool="' + tool + '"]'],
        text:
          field === 'size'
            ? 'Choose Chamfer for a ' + goal + ' mm bevel on both rims of ' + f.name + '.'
            : 'Choose Extrude on ' + f.name + '. Set ' + label + ' to ' + goal + ' mm.',
      }
    if (field === 'h' && f.through)
      return {
        targets: ['.context [title="Set a finite depth"]'],
        text: 'Choose Set depth to enter a fixed cut depth.',
      }
    if (field === 'size' && f.rim !== 'both')
      return {
        targets: ['.context [aria-label="Finish edges"]'],
        text: 'Choose Both to bevel both rims.',
        tag: 'Both',
      }
    return {
      targets: ['.context [aria-label="Tool amount"]', '[aria-label="Handle dimension"]'],
      text: 'Set ' + label + ' on ' + f.name + ' to ' + goal + ' mm and confirm.',
      tag: goal + ' mm',
    }
  }
  if (!ed.sideOpen) return open()
  const label = {
    w: 'Diameter',
    radius: 'Corner radius',
    angle: 'Sweep angle',
    x: 'Horizontal',
    y: 'Vertical',
    z: 'Base offset',
  }[field]
  const position = ['x', 'y', 'z'].includes(field)
  const amount = goal + (field === 'angle' ? '°' : ' mm')
  return {
    targets: [
      ...(position ? ['.position-fields:not([open]) > summary'] : []),
      '.properties [aria-label="' + label + '"]',
    ],
    text: (position ? 'Expand Position and set ' : 'Set ') + label + ' on ' + f.name + ' to ' + amount + '.',
    tag: amount,
  }
}
