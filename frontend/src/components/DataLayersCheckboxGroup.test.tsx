import { fireEvent, screen } from '@testing-library/react'

import { DataLayersCheckboxGroup } from './DataLayersCheckboxGroup'
import { render } from '@/test-utils'
import { useDataLayers, useHasDataLayersOn } from '@/features/map/map-slice'
import { DataLayer } from '@/interfaces/data-layers'
import { DATA_LAYER_GROUPS } from '@/constants/data-layers'

interface State {
  dataLayers?: DataLayer[]
  hasDataLayersOn?: boolean
}

describe('Test suite for DataLayersCheckboxGroup', () => {
  function renderComponent(
    isSmall = false,
    className: string | undefined = undefined,
  ) {
    const state: State = {}
    const TestComponent = () => {
      Object.assign(state, {
        dataLayers: useDataLayers(),
        hasDataLayersOn: useHasDataLayersOn(),
      })
      return <DataLayersCheckboxGroup isSmall={isSmall} className={className} />
    }
    const { user } = render(<TestComponent />, {
      withStateProvider: true,
      withRouter: true,
    })
    return { user, state }
  }

  it('should render large DataLayersCheckboxGroup', async () => {
    const { user, state } = renderComponent(false, 'test-class')
    screen.getByText(/^All data layers sourced from GeoBC/)

    const div = screen.getByTestId('data-layers-checkbox-group')
    expect(div).not.toHaveClass('data-layers-checkbox-group--small')
    expect(div).toHaveClass('test-class')

    DATA_LAYER_GROUPS.forEach(({ name, layers }) => {
      screen.getByRole('button', { name, pressed: true })
      layers.forEach((layer) => {
        if (layer.url) {
          const cb = screen.getByLabelText(layer.name)
          expect(cb).not.toBeChecked()
          expect(cb).toBeEnabled()
        }
      })
    })

    expect(screen.queryByText('Available Layers')).not.toBeInTheDocument()

    const toggle = screen.getByRole('button', {
      name: 'Aquifers and Water Wells',
      pressed: true,
    })
    // should be expanded by default
    screen.getByText('Aquifers - All')

    await user.click(toggle)

    // Should be collapsed now
    screen.getByRole('button', {
      name: 'Aquifers and Water Wells',
      pressed: false,
    })
    expect(screen.queryByText('Aquifers - All')).not.toBeInTheDocument()

    const cb = screen.getByLabelText('FWA Wetlands')
    expect(cb).not.toBeChecked()

    await user.click(cb)
    expect(cb).toBeChecked()
    expect(state.dataLayers).toHaveLength(1)
    expect(state.hasDataLayersOn).toBe(true)

    const resetBtn = screen.getByRole('button', { name: 'Clear All' })
    await user.click(resetBtn)
  })

  it('should render small DataLayersCheckboxGroup', async () => {
    const { user, state } = renderComponent(true)
    screen.getByText(/^All data layers sourced from GeoBC/)
    expect(state.dataLayers).toHaveLength(0)

    const div = screen.getByTestId('data-layers-checkbox-group')
    expect(div).toHaveClass('data-layers-checkbox-group--small')

    const cb = screen.getByLabelText('Water Rights - Licences')
    expect(cb).not.toBeChecked()

    await user.click(cb)
    expect(cb).toBeChecked()
    expect(state.dataLayers).toHaveLength(1)
    expect(state.hasDataLayersOn).toBe(true)

    const resetLink = screen.getByRole('button', { name: 'Clear All' })
    await user.click(resetLink)
  })

  it('should toggle layer legend graphic and handle load error', async () => {
    const { user } = renderComponent(false)

    const layerName = 'Water Licence Points of Diversion – Springs'
    expect(
      screen.queryByRole('img', { name: `${layerName} legend` }),
    ).not.toBeInTheDocument()

    const legendBtn = screen.getByRole('button', {
      name: `Legend for ${layerName}`,
    })
    expect(legendBtn).toHaveAttribute('aria-expanded', 'false')

    await user.click(legendBtn)
    expect(legendBtn).toHaveAttribute('aria-expanded', 'true')

    const img = screen.getByRole('img', { name: `${layerName} legend` })
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining('REQUEST=GetLegendGraphic'),
    )
    expect(img).toHaveAttribute('src', expect.stringContaining('STYLE=1836'))
    expect(img.parentElement).toHaveClass('wl-pod-springs')

    fireEvent.error(img)
    expect(screen.getByText('Legend unavailable')).toBeInTheDocument()

    await user.click(legendBtn)
    expect(legendBtn).toHaveAttribute('aria-expanded', 'false')

    // Reopening resets error state and retries loading the legend image
    await user.click(legendBtn)
    expect(legendBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByText('Legend unavailable')).not.toBeInTheDocument()
    const reloadedImg = screen.getByRole('img', { name: `${layerName} legend` })
    expect(reloadedImg).toBeInTheDocument()

    // Multi-rule legend image (>24px) does not duplicate layer name
    Object.defineProperty(reloadedImg, 'naturalWidth', {
      configurable: true,
      value: 214,
    })
    Object.defineProperty(reloadedImg, 'naturalHeight', {
      configurable: true,
      value: 80,
    })
    fireEvent.load(reloadedImg)
    expect(reloadedImg.parentElement).not.toHaveClass('data-layer-legend--single')
    expect(screen.getAllByText(layerName)).toHaveLength(1)

    // Single-icon legend image (<=24px) replicates layer name next to icon
    const singleLayerName = 'ALC Agricultural Land Reserve Lines'
    await user.click(
      screen.getByRole('button', { name: `Legend for ${singleLayerName}` }),
    )
    const singleImg = screen.getByRole('img', {
      name: `${singleLayerName} legend`,
    })
    Object.defineProperty(singleImg, 'naturalWidth', {
      configurable: true,
      value: 20,
    })
    Object.defineProperty(singleImg, 'naturalHeight', {
      configurable: true,
      value: 20,
    })
    fireEvent.load(singleImg)
    expect(singleImg.parentElement).toHaveClass('data-layer-legend--single')
    expect(screen.getAllByText(singleLayerName)).toHaveLength(2)
  })

  it('should auto-expand legend when layer is checked and collapse on uncheck', async () => {
    const { user } = renderComponent(false)

    const layerName = 'Aquifers - Subtype'
    const cb = screen.getByLabelText(layerName)
    const legendBtn = screen.getByRole('button', {
      name: `Legend for ${layerName}`,
    })
    expect(legendBtn).toHaveAttribute('aria-expanded', 'false')

    await user.click(cb)
    expect(cb).toBeChecked()
    expect(legendBtn).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByRole('img', { name: `${layerName} legend` }),
    ).toBeInTheDocument()

    // Manual collapse while checked
    await user.click(legendBtn)
    expect(legendBtn).toHaveAttribute('aria-expanded', 'false')

    // Uncheck collapses (and keeps collapsed)
    await user.click(cb)
    expect(cb).not.toBeChecked()
    expect(legendBtn).toHaveAttribute('aria-expanded', 'false')
  })

  it('should crop top "Labels Only" row for FWA layers with legendCropTop', async () => {
    const { user } = renderComponent(false)

    await user.click(screen.getByLabelText('FWA Lakes'))
    const img = screen.getByRole('img', { name: 'FWA Lakes legend' })
    expect(img).toHaveStyle({ marginTop: '-20px' })
    expect(img.parentElement).toHaveClass('data-layer-legend-crop')
  })
})
