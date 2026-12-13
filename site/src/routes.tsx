import { Navigate, type RouteObject } from 'react-router'
import { AppRoot, CONSENT_PATH, LeaveGate, RequireAdmin, RequireFullAdmin } from './auth/AppGate'
import { Pairings } from './pages/player/Pairings'
import { ReportResult } from './pages/player/ReportResult'
import { Placeholder } from './pages/Placeholder'
import { Home } from './pages/player/Home'
import { MembershipListEntry } from './pages/player/ProspectHome'
import { Roster } from './pages/admin/Roster'
import { MyList } from './pages/player/MyList'
import { LeagueInfo } from './pages/player/LeagueInfo'
import { Players } from './pages/player/Players'
import { PickemLeaderboard, Pickems } from './pages/player/Pickems'

// One line per route, to keep merges small. A later commit replaces a line's element with its page.
export const routes: RouteObject[] = [
  {
    element: <AppRoot />,
    children: [
      { path: CONSENT_PATH, element: <LeaveGate /> },
      { path: '/', element: <Home /> },
      { path: '/players', element: <Players /> },
      { path: '/pairings', element: <Pairings /> },
      { path: '/game/:gameNo', element: <Navigate to="/pairings" replace /> },
      { path: '/game/:gameNo/result', element: <ReportResult /> },
      { path: '/pickems', element: <Pickems /> },
      { path: '/pickems/leaderboard', element: <PickemLeaderboard /> },
      { path: '/my-list', element: <MembershipListEntry><MyList /></MembershipListEntry> },
      { path: '/info', element: <LeagueInfo /> },
      { path: '/info/:page', element: <LeagueInfo /> },
      // Admin pages sit behind the admin guard. One line per route, as above.
      {
        element: <RequireAdmin />,
        children: [
          { path: '/admin', lazy: async () => ({ Component: (await import('./pages/admin/Dashboard')).Dashboard }) },
          { path: '/admin/whitelist', lazy: async () => ({ Component: (await import('./pages/admin/Whitelist')).Whitelist }) },
          { path: '/admin/roster', element: <Roster /> },
          { path: '/admin/season', HydrateFallback: () => <p role="status">Loading season</p>, lazy: async () => ({ Component: (await import('./pages/admin/Season')).Season }) },
          { path: '/admin/start', HydrateFallback: () => <p role="status">Loading season</p>, lazy: async () => ({ Component: (await import('./pages/admin/StartSeason')).StartSeason }) },
          { path: '/admin/disputes', lazy: async () => ({ Component: (await import('./pages/admin/Disputes')).Disputes }) },
          {
            element: <RequireFullAdmin />,
            children: [
              { path: '/admin/fixit', HydrateFallback: () => <p role="status">Loading Fix it</p>, lazy: async () => ({ Component: (await import('./pages/admin/FixIt')).FixIt }) },
              { path: '/admin/csv', lazy: async () => ({ Component: (await import('./pages/admin/Csv')).Csv }) },
            ],
          },
          { path: '/admin/pickems', lazy: async () => ({ Component: (await import('./pages/admin/PickemReport')).PickemReport }) },
        ],
      },
      { path: '*', element: <Placeholder title="Page not found" /> },
    ],
  },
]
