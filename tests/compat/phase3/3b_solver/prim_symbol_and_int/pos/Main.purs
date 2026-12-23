module Main where

import Data.Reflectable (class Reflectable, reflectType)
import Data.Reflectable as DR
import Data.Symbol (class IsSymbol, reflectSymbol)
import Data.Symbol as DS
import Prim.Boolean as PBool
import Prim.Int as PInt
import Prim.Ordering as POrd
import Prim.Symbol as Sym

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

-- 1. Prim.Symbol.Compare: UTF-16 code-unit order ("😀" = D83D DE00 < "\xE000" = E000 -> LT)
runSymCmp :: forall o. Sym.Compare "😀" "\xE000" o => Proxy o
runSymCmp = Proxy

checkSymCmp :: Proxy POrd.LT
checkSymCmp = runSymCmp

-- 2. Prim.Symbol.Cons: Unicode code point (head of "😀a" is "😀", tail is "a")
runSymCons :: forall h t. Sym.Cons h t "😀a" => IsSymbol h => IsSymbol t => { h :: String, t :: String, ph :: Proxy h, pt :: Proxy t }
runSymCons =
  { h: reflectSymbol (DS.Proxy :: DS.Proxy h)
  , t: reflectSymbol (DS.Proxy :: DS.Proxy t)
  , ph: Proxy
  , pt: Proxy
  }

checkSymCons :: { h :: String, t :: String, ph :: Proxy "😀", pt :: Proxy "a" }
checkSymCons = runSymCons

-- 3. Prim.Symbol.Append forward + reverse left + reverse right
runAppFwd :: forall c. Sym.Append "foo" "bar" c => IsSymbol c => { s :: String, p :: Proxy c }
runAppFwd = { s: reflectSymbol (DS.Proxy :: DS.Proxy c), p: Proxy }

checkAppFwd :: { s :: String, p :: Proxy "foobar" }
checkAppFwd = runAppFwd

runAppRevL :: forall l. Sym.Append l "bar" "foobar" => IsSymbol l => { s :: String, p :: Proxy l }
runAppRevL = { s: reflectSymbol (DS.Proxy :: DS.Proxy l), p: Proxy }

checkAppRevL :: { s :: String, p :: Proxy "foo" }
checkAppRevL = runAppRevL

runAppRevR :: forall r. Sym.Append "foo" r "foobar" => IsSymbol r => { s :: String, p :: Proxy r }
runAppRevR = { s: reflectSymbol (DS.Proxy :: DS.Proxy r), p: Proxy }

checkAppRevR :: { s :: String, p :: Proxy "bar" }
checkAppRevR = runAppRevR

-- 4. Prim.Int.Add, Mul, Compare, ToString (including negative ints)
runAdd :: forall s. PInt.Add (-5) 12 s => Reflectable s Int => { n :: Int, p :: Proxy s }
runAdd = { n: reflectType (DR.Proxy :: DR.Proxy s), p: Proxy }

checkAdd :: { n :: Int, p :: Proxy 7 }
checkAdd = runAdd

runMul :: forall p. PInt.Mul (-3) 7 p => Reflectable p Int => { n :: Int, p :: Proxy p }
runMul = { n: reflectType (DR.Proxy :: DR.Proxy p), p: Proxy }

checkMul :: { n :: Int, p :: Proxy (-21) }
checkMul = runMul

runIntCmp :: forall o. PInt.Compare (-10) 2 o => Proxy o
runIntCmp = Proxy

checkIntCmp :: Proxy POrd.LT
checkIntCmp = runIntCmp

runToStr :: forall s. PInt.ToString (-42) s => IsSymbol s => { s :: String, p :: Proxy s }
runToStr = { s: reflectSymbol (DS.Proxy :: DS.Proxy s), p: Proxy }

checkToStr :: { s :: String, p :: Proxy "-42" }
checkToStr = runToStr

-- 5. Prim.Boolean & Prim.Ordering
checkBoolTrue :: Boolean
checkBoolTrue = reflectType (DR.Proxy :: DR.Proxy PBool.True)

checkBoolFalse :: Boolean
checkBoolFalse = reflectType (DR.Proxy :: DR.Proxy PBool.False)

checkOrdProxy :: Proxy POrd.GT
checkOrdProxy = Proxy
