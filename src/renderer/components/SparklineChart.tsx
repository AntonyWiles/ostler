import React from 'react'

interface SparklineChartProps {
  data: number[]
  width?: number
  height?: number
  color?: string
}

export const SparklineChart: React.FC<SparklineChartProps> = ({
  data,
  width = 120,
  height = 32,
  color = 'var(--color-accent)'
}) => {
  if (!data || data.length === 0) return null

  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1

  const points = data.map((d, i) => {
    const x = (i / (data.length - 1 || 1)) * width
    const y = height - ((d - min) / range) * height
    return `${x},${y}`
  })

  const polylinePoints = points.join(' ')
  const polygonPoints = `0,${height} ${polylinePoints} ${width},${height}`

  return (
    <svg width={width} height={height} className="sparkline" viewBox={`0 0 ${width} ${height}`}>
      <polygon points={polygonPoints} fill={color} opacity={0.2} />
      <polyline
        points={polylinePoints}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
