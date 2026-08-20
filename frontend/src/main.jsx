import React from 'react'
import ReactDOM from 'react-dom/client'
import { createHashRouter, RouterProvider } from 'react-router-dom'
import Layout from './components/Layout'
import Overview from './pages/Overview'
import ProjectDetail from './pages/ProjectDetail'
import Explorer from './pages/Explorer'
import ChokePoints from './pages/ChokePoints'
import Advisories from './pages/Advisories'
import NotFound from './pages/NotFound'
import './index.css'

// Hash routing keeps deep links working on any static host without rewrite rules.
const router = createHashRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'projects/:name', element: <ProjectDetail /> },
      { path: 'explorer', element: <Explorer /> },
      { path: 'choke-points', element: <ChokePoints /> },
      { path: 'advisories', element: <Advisories /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
)
