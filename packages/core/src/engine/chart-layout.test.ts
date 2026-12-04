import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { TopiaEngine } from './workspace-service.js'

it('updates one chart setting at a time, validates properties, and undoes category changes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'topia-chart-layout-'))
  const engine = new TopiaEngine({ workspaceDir: directory })
  try {
    const { collection, view, block } = engine.createDatabase({ parentId: engine.getSpaces()[0].id, parentTable: 'space', name: 'Chart test',
      schema: { title: { id: 'title', name: 'Name', type: 'title' }, gain: { id: 'gain', name: 'Gain', type: 'number' },
        checked: { id: 'checked', name: 'Checked', type: 'checkbox' } } })
    const chart = engine.createDatabaseView(collection.id, block.id, 'Gains', 'chart')
    const read = () => engine.getDatabaseBundle(collection.id)?.views.find(item => item.id === chart.id)?.format
    engine.updateChartLayout(chart.id, { kind: 'type', type: 'horizontal_bar' })
    engine.updateChartLayout(chart.id, { kind: 'metric', metric: 'average', propertyId: 'gain' })
    engine.updateChartLayout(chart.id, { kind: 'category_visibility', key: 'boolean:false', visible: false })
    expect(read()).toMatchObject({ chart_kind: 'horizontal_bar', chart_metric_prop: 'gain', chart_metric_kind: 'average',
      chart_hidden_categories: ['boolean:false'] })
    expect(() => engine.updateChartLayout(view.id, { kind: 'type', type: 'number' })).toThrow(/Chart view/)
    expect(() => engine.updateChartLayout(chart.id, { kind: 'metric', metric: 'sum', propertyId: 'checked' })).toThrow(/numeric/)
    engine.updateChartLayout(chart.id, { kind: 'group', propertyId: 'title' })
    expect(read()?.chart_hidden_categories).toEqual([])
    engine.undo()
    expect(read()?.chart_hidden_categories).toEqual(['boolean:false'])
    expect(read()?.chart_kind).toBe('horizontal_bar')
    engine.updateChartLayout(chart.id, { kind: 'series', propertyId: 'checked' })
    engine.updateChartLayout(chart.id, { kind: 'series_visibility', key: 'boolean:true', visible: false })
    engine.updateChartLayout(chart.id, { kind: 'bar_mode', mode: 'stacked' })
    engine.updateChartLayout(chart.id, { kind: 'date_unit', unit: 'week' })
    expect(read()).toMatchObject({ chart_series_by: 'checked', chart_bar_mode: 'stacked', chart_hidden_series: ['boolean:true'] })
    engine.updateChartLayout(chart.id, { kind: 'group', propertyId: 'checked' })
    expect(read()).toMatchObject({ chart_series_by: null, chart_hidden_series: [] })
    engine.undo()
    expect(read()).toMatchObject({ chart_series_by: 'checked', chart_hidden_series: ['boolean:true'] })
  } finally {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
