module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

class Same (a :: Type) (b :: Type) (r :: Symbol) | a b -> r where
  sameTag :: Proxy a -> Proxy b -> Proxy r -> String

instance Same a a "Y" where
  sameTag _ _ _ = "Y"
else instance Same a b "N" where
  sameTag _ _ _ = "N"

-- Independent class proving skolem Unknown only blocks its own affected chain
class Always (a :: Type) where
  alwaysVal :: Proxy a -> Int

instance Always a where
  alwaysVal _ = 7

same :: forall a b r. Same a b r => Proxy a -> Proxy b -> { p :: Proxy r, tag :: String }
same pa pb = { p: Proxy, tag: sameTag pa pb (Proxy :: Proxy r) }

resYes :: { p :: Proxy "Y", tag :: String }
resYes = same (Proxy :: Proxy Int) (Proxy :: Proxy Int)

resNo :: { p :: Proxy "N", tag :: String }
resNo = same (Proxy :: Proxy Int) (Proxy :: Proxy String)

-- Rigid skolem `t` matches `Same t t "Y"` cleanly AND resolves independent `Always t`
resSkolemSame :: forall t. Proxy t -> { p :: Proxy "Y", tag :: String, other :: Int }
resSkolemSame pt =
  let r = same pt pt
  in { p: r.p, tag: r.tag, other: alwaysVal pt }

runSkolem :: { p :: Proxy "Y", tag :: String, other :: Int }
runSkolem = resSkolemSame (Proxy :: Proxy Boolean)
