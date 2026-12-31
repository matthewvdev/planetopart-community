import { watchSteps } from './watchSteps.ts'
import { v8Steps, type PracticeEdit } from './v8Steps.ts'

export type AssemblyStage = {
  id: string
  through: string
  title: string
  instruction: string
  hint: string
  success: string
  action: string
  edits?: readonly PracticeEdit[]
  variable?: { name: string; initial: string; goal: number }
}

export const assemblies = [
  {
    id: 'watch',
    title: 'Mechanical wristwatch',
    description: 'Sketch a case and dial, pattern the markers and shape the hands and straps.',
    stages: watchSteps,
  },
  {
    id: 'v8',
    title: 'V8 engine',
    description: 'Work on a staged engine model. Extrude, cut, bevel and link dimensions across both banks.',
    stages: v8Steps,
  },
] as const

export type AssemblyStep = (typeof assemblies)[number]['stages'][number]['id']
export const assemblyCourses = assemblies.map(({ id, title, description, stages }) => ({
  id,
  title,
  description,
  steps: stages.map((s) => s.id),
}))
const stages = new Map<string, Omit<AssemblyStage, 'through'>>()
for (const course of assemblies) for (const s of course.stages) stages.set(s.id, s)
export const assemblyTitles = Object.fromEntries([...stages].map(([key, s]) => [key, s.title])) as Record<
  AssemblyStep,
  string
>
export function isAssemblyStep(task: string): task is AssemblyStep {
  return stages.has(task)
}
export function assemblyStage(task: AssemblyStep) {
  return stages.get(task)!
}
