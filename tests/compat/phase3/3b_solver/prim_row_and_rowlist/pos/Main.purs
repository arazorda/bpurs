module Main where

import Prim.Row as Row
import Prim.RowList as RL

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

-- 1. Prim.Row.Cons (forward and reverse)
runConsRev :: forall r. Row.Cons "a" Int r (a :: Int, b :: String) => Proxy r
runConsRev = Proxy

checkConsRev :: Proxy (b :: String)
checkConsRev = runConsRev

runConsFwd :: forall r. Row.Cons "x" Boolean (y :: Int) r => Proxy r
runConsFwd = Proxy

checkConsFwd :: Proxy (x :: Boolean, y :: Int)
checkConsFwd = runConsFwd

-- 2. Prim.Row.Lacks
runLacks :: Row.Lacks "z" (a :: Int, b :: String) => Int
runLacks = 11

checkLacks :: Int
checkLacks = runLacks

-- 3. Prim.Row.Union reverse subtraction from right end (preserving duplicate labels)
runUnionRev :: forall l. Row.Union l (a :: String, b :: Boolean) (a :: Int, a :: String, b :: Boolean) => Proxy l
runUnionRev = Proxy

checkUnionRev :: Proxy (a :: Int)
checkUnionRev = runUnionRev

-- 4. Prim.Row.Nub first-occurrence wins
runNub :: forall r. Row.Nub (a :: Int, a :: String, b :: Boolean, b :: Int) r => Proxy r
runNub = Proxy

checkNub :: Proxy (a :: Int, b :: Boolean)
checkNub = runNub

-- 5. Prim.RowList.RowToList UTF-16 code-unit order: "😀" (D83D DE00) < "\xE000" (E000)
runRL :: forall rl. RL.RowToList ("\xE000" :: String, "😀" :: Int) rl => Proxy rl
runRL = Proxy

checkRL :: Proxy (RL.Cons "😀" Int (RL.Cons "\xE000" String RL.Nil))
checkRL = runRL
