import { assemblyCourses, isAssemblyStep, type AssemblyStep } from './guidedAssemblies.ts'
import { builds, isBuildStep, type BuildStep } from './guidedBuilds.ts'
import { isStep, steps, type Step, type Task } from './tutorialPart.ts'

export type GuidedStep = Step | BuildStep | AssemblyStep
export type Course = {
  id: 'controller' | (typeof builds)[number]['id'] | (typeof assemblyCourses)[number]['id']
  title: string
  description: string
  steps: readonly GuidedStep[]
}
export const courses: readonly Course[] = [
  ...builds,
  {
    id: 'controller',
    title: 'Desktop controller',
    description: 'Build the case, controls and cable, then check and export the assembly.',
    steps,
  },
  ...assemblyCourses,
]
export const guidedStep = (task: string): task is GuidedStep =>
  isStep(task) || isBuildStep(task) || isAssemblyStep(task)
export const courseFor = (task: Task) => courses.find((c) => c.steps.some((t) => t === task))
export const sequence = (task: Task): readonly GuidedStep[] => courseFor(task)?.steps ?? []
