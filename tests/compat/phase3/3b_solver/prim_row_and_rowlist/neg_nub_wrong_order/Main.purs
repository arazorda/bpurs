module Main where

import Prim.Row as Row

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

runNub :: forall r. Row.Nub (a :: Int, a :: String) r => Proxy r
runNub = Proxy

-- First occurrence (`Int`) wins; expecting `String` must fail
bad :: Proxy (a :: String)
bad = runNub
