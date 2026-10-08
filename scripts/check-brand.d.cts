export function brandValue(brandSource: string, key: string): string
export function checkBrand(
  packageJson: { build?: { productName?: string; appId?: string } },
  brandSource: string
): string[]
