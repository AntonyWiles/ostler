import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { checkBrand } from '../../scripts/check-brand.cjs'

const root = join(__dirname, '..', '..')
const brandSource = readFileSync(join(root, 'src', 'shared', 'brand.ts'), 'utf8')
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

describe('check-brand', () => {
  it('passes when package.json agrees with brand.ts', () => {
    expect(checkBrand(packageJson, brandSource)).toEqual([])
  })

  it('fails when build.productName differs from BRAND.fullName', () => {
    const problems = checkBrand(
      { build: { ...packageJson.build, productName: 'Renamed' } },
      brandSource
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('build.productName')
  })

  it('fails when build.appId differs from BRAND.appUserModelId', () => {
    const problems = checkBrand(
      { build: { ...packageJson.build, appId: 'com.other' } },
      brandSource
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('build.appId')
  })

  it('fails when the installer registers a different deep-link scheme from BRAND.urlScheme', () => {
    const problems = checkBrand(
      { build: { ...packageJson.build, protocols: [{ name: 'Link', schemes: ['other'] }] } },
      brandSource
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('build.protocols')
  })
})
