import { BRAND } from '../brand'
import { SAMPLE_TEMPLATE_ID } from '../ostler-api/template-types'
import blank from './blank.json'
import contentCalendar from './content-calendar.json'
import eventPlanning from './event-planning.json'
import marketingCampaign from './marketing-campaign.json'
import movingHouse from './moving-house.json'
import productLaunch from './product-launch.json'
import sample from './sample.json'
import softwareProject from './software-project.json'
import studyPlan from './study-plan.json'
import websiteLaunch from './website-launch.json'

/**
 * The templates that ship with the app, as project package files (P5.8), in
 * the order the picker shows them. Each is checked by
 * `validateProjectPackage` when it is used, and every file in this folder is
 * checked by the tests. The sample project takes its name from `BRAND`.
 */
export const BUILT_IN_TEMPLATES: readonly { id: string; json: unknown }[] = [
  { id: 'blank', json: blank },
  { id: 'software-project', json: softwareProject },
  { id: 'website-launch', json: websiteLaunch },
  { id: 'marketing-campaign', json: marketingCampaign },
  { id: 'event-planning', json: eventPlanning },
  { id: 'content-calendar', json: contentCalendar },
  { id: 'product-launch', json: productLaunch },
  { id: 'moving-house', json: movingHouse },
  { id: 'study-plan', json: studyPlan },
  {
    id: SAMPLE_TEMPLATE_ID,
    json: { ...sample, project: { ...sample.project, name: BRAND.sampleProjectName } }
  }
]
