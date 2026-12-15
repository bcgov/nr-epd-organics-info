import { WMSTileLayerProps } from 'react-leaflet'

export interface DataLayer extends WMSTileLayerProps {
  name: string
  // URL to the BC Data Catalogue
  webUrl: string
  // Pixels to crop from top of GetLegendGraphic image (e.g. to hide "Labels Only" rows)
  legendCropTop?: number
}

export interface DataLayerGroup {
  name: string
  layers: DataLayer[]
}
