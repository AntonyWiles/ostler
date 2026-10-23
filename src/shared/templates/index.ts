import { BRAND } from '../brand'
import { localizeDemoMoney } from '../demo-money'
import { ADVANCED_DEMO_TEMPLATE_ID, SAMPLE_TEMPLATE_ID } from '../ostler-api/template-types'
import blank from './blank.json'
import contentCalendar from './content-calendar.json'
import demoAdvanced from './demo-advanced.json'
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
 * checked by the tests. The demo projects take their names from `BRAND`.
 *
 * A template with `demo` is a demo project that comes with its history, as a
 * project file does: time, billings, status updates, rules, contacts, links
 * and a baseline. Its absolute dates are written around `demo.anchor` and
 * move to today when it is used (`shiftDemoDates`). Their money has no
 * currency until it is read: each read is in the user's own currency
 * (`localizeDemoMoney`), so a change of regional format shows in the next demo.
 */
export const BUILT_IN_TEMPLATES: readonly {
  id: string
  json: unknown
  demo?: { anchor: string }
}[] = [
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
    get json() {
      return localizeDemoMoney({
        ...sample,
        project: { ...sample.project, name: BRAND.sampleProjectName }
      })
    }
  },
  {
    id: ADVANCED_DEMO_TEMPLATE_ID,
    get json() {
      return localizeDemoMoney({
        ...demoAdvanced,
        project: { ...demoAdvanced.project, name: BRAND.advancedDemoProjectName }
      })
    },
    demo: { anchor: '2026-01-15' }
  }
]
