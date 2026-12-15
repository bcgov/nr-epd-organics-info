import { useState, useEffect } from 'react'
import {
  Button,
  Checkbox,
  Collapse,
  FormControlLabel,
  FormGroup,
  IconButton,
  Stack,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import RemoveIcon from '@mui/icons-material/Remove'
import clsx from 'clsx'

import { useIsDataLayerOn } from '@/features/map/map-slice'
import { DataLayer, DataLayerGroup } from '@/interfaces/data-layers'
import { getLegendGraphicUrl } from '@/utils/map-utils'

import DownArrow from '@/assets/svgs/fa-caret-down.svg?react'

import './DataLayersToggleGroup.css'

type ForceAction = 'collapse' | 'expand' | null

interface Props {
  group: DataLayerGroup
  onLayerToggle: (layer: DataLayer) => void
  isSmall: boolean
  forceAction?: ForceAction
  setForceAction: (action: ForceAction) => void
}

interface DataLayerItemProps {
  layer: DataLayer
  checked: boolean
  onToggle: (layer: DataLayer) => void
}

function DataLayerItem({
  layer,
  checked,
  onToggle,
}: Readonly<DataLayerItemProps>) {
  const [isLegendOpen, setIsLegendOpen] = useState<boolean>(checked)
  const [hasError, setHasError] = useState<boolean>(false)
  const [isSingleIcon, setIsSingleIcon] = useState<boolean>(false)
  const legendUrl = getLegendGraphicUrl(layer)

  const legendImg = legendUrl ? (
    <img
      src={legendUrl}
      alt={`${layer.name} legend`}
      className="data-layer-legend-img"
      style={
        layer.legendCropTop ? { marginTop: -layer.legendCropTop } : undefined
      }
      onLoad={(e) => {
        const { naturalWidth, naturalHeight } = e.currentTarget
        setIsSingleIcon(
          naturalWidth > 0 &&
            naturalHeight > 0 &&
            naturalWidth <= 24 &&
            naturalHeight <= 24,
        )
      }}
      onError={() => setHasError(true)}
    />
  ) : null

  useEffect(() => {
    if (checked) {
      setHasError(false)
    }
    setIsLegendOpen(checked)
  }, [checked])

  return (
    <div>
      <div className="data-layers-checkbox-row">
        <FormControlLabel
          control={<Checkbox />}
          checked={checked}
          label={layer.name}
          className="data-layers-checkbox-item"
          onChange={() => onToggle(layer)}
        />
        {legendUrl && (
          <IconButton
            size="small"
            className={clsx(
              'data-layer-legend-button',
              isLegendOpen && 'data-layer-legend-button--active',
            )}
            aria-label={`Legend for ${layer.name}`}
            aria-expanded={isLegendOpen}
            title={isLegendOpen ? 'Hide legend' : 'Show legend'}
            onClick={() => {
              if (!isLegendOpen) {
                setHasError(false)
              }
              setIsLegendOpen((prev) => !prev)
            }}
          >
            {isLegendOpen ? (
              <RemoveIcon fontSize="small" />
            ) : (
              <AddIcon fontSize="small" />
            )}
          </IconButton>
        )}
      </div>
      {legendUrl && (
        <Collapse in={isLegendOpen} timeout="auto" unmountOnExit>
          <div
            className={clsx(
              'data-layer-legend',
              isSingleIcon && 'data-layer-legend--single',
              layer.className,
            )}
          >
            {hasError ? (
              <Typography variant="caption" color="text.secondary">
                Legend unavailable
              </Typography>
            ) : (
              <>
                {layer.legendCropTop ? (
                  <div className="data-layer-legend-crop">{legendImg}</div>
                ) : (
                  legendImg
                )}
                {isSingleIcon && (
                  <Typography
                    variant="caption"
                    className="data-layer-legend-label"
                  >
                    {layer.name}
                  </Typography>
                )}
              </>
            )}
          </div>
        </Collapse>
      )}
    </div>
  )
}

export function DataLayersToggleGroup({
  group,
  onLayerToggle,
  isSmall,
  forceAction,
  setForceAction,
}: Readonly<Props>) {
  const [expanded, setExpanded] = useState<boolean>(true)
  const isDataLayerChecked = useIsDataLayerOn()

  // Track when global expand/collapse was last triggered
  const [lastGlobalAction, setLastGlobalAction] = useState<
    'collapse' | 'expand' | null
  >(null)

  useEffect(() => {
    if (forceAction && forceAction !== lastGlobalAction) {
      setExpanded(forceAction === 'expand')
      setLastGlobalAction(forceAction)
      // Reset the force action after it's been applied
      setTimeout(() => setForceAction(null), 0)
    }
  }, [forceAction, lastGlobalAction, setForceAction])

  const onToggle = () => {
    setExpanded(!expanded)
    // Reset the global action tracking when user manually toggles
    setLastGlobalAction(null)
  }

  return (
    <Stack
      direction="column"
      className={clsx(
        'data-layers-toggle-group',
        isSmall && 'data-layers-toggle-group--small',
      )}
    >
      <Button
        onClick={onToggle}
        className="data-layers-toggle-button"
        size="small"
        variant="text"
        aria-label={group.name}
        aria-pressed={expanded}
        endIcon={
          <DownArrow
            className={clsx(
              'data-layers-expand-arrow',
              expanded && 'data-layers-expand-arrow--invert',
            )}
          />
        }
      >
        {group.name}
      </Button>
      <Collapse in={expanded} timeout="auto" unmountOnExit>
        <FormGroup className="data-layers-checkbox-list">
          {group.layers.map((layer: DataLayer) =>
            layer.url ? (
              <DataLayerItem
                key={`dataLayerCheckBox-${layer.name}`}
                layer={layer}
                checked={isDataLayerChecked(layer)}
                onToggle={onLayerToggle}
              />
            ) : null,
          )}
        </FormGroup>
      </Collapse>
    </Stack>
  )
}
