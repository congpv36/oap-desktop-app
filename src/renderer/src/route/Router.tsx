import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Path } from '@renderer/route/Path'
import Login from '@renderer/windows/Login'
import Main from '@renderer/windows/Main'

function Router() {
  return (
    <HashRouter>
      <Routes>
        <Route path={Path.main} element={<Main />}>
          <Route index element={<Navigate to="create-account" replace />} />
          <Route path="create-account" element={null} />
          <Route path="withdraw-close" element={null} />
          <Route path="change-member-password" element={null} />
          <Route path="super-credential" element={null} />
          <Route path="abnormal-bet" element={null} />
        </Route>

        <Route path={Path.login} element={<Login />} />
      </Routes>
    </HashRouter>
  )
}

export default Router
