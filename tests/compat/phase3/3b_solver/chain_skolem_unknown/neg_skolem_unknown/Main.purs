module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

class Same (a :: Type) (b :: Type) (r :: Symbol) | a b -> r
instance Same a a "Y"
else instance Same a b "N"

same :: forall a b r. Same a b r => Proxy a -> Proxy b -> Proxy r
same _ _ = Proxy

-- Against rigid skolem `t` and `Int`, `Same a a "Y"` is Unknown and MUST block fallthrough to `else`
bad :: forall t. Proxy t -> Proxy "N"
bad pt = same pt (Proxy :: Proxy Int)
