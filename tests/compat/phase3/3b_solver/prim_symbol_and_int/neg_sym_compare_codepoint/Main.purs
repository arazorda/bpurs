module Main where

import Prim.Ordering as POrd
import Prim.Symbol as Sym

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

runSymCmp :: forall o. Sym.Compare "😀" "\xE000" o => Proxy o
runSymCmp = Proxy

-- UTF-16 order gives LT (0xD83D < 0xE000), NOT GT (Unicode code-point order would be wrong)
bad :: Proxy POrd.GT
bad = runSymCmp
