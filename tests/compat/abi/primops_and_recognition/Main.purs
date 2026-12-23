module Main where

import Data.Semiring (mul)
import Data.Ring (negate)
import Data.Int.Bits (zshr)
import Data.HeytingAlgebra (conj, disj)

data Unit = Unit

unit :: Unit
unit = Unit

-- 1. Stock Int multiplication overflow: ((2147483647 * 2147483647) | 0) === 0 (NOT Math.imul === 1!)
mulOverflowConst :: Int
mulOverflowConst = mul 2147483647 2147483647

mulDyn :: Int -> Int -> Int
mulDyn a b = mul a b

-- 2. Saturated recognized `zshr` emits `((a >>> b) | 0)` => (-8 >>> 0) | 0 === -8
zshrSatConst :: Int
zshrSatConst = zshr (-8) 0

zshrSatDyn :: Int -> Int -> Int
zshrSatDyn a b = zshr a b

zshrShift32 :: Int
zshrShift32 = zshr (-8) 32

-- 3. Higher-order opaque `zshr` calls `Data.Int.Bits.js` directly => -8 >>> 0 === 4294967288
applyBin :: (Int -> Int -> Int) -> Int -> Int -> Int
applyBin f a b = f a b

zshrHigherOrder :: Int
zshrHigherOrder = applyBin zshr (-8) 0

-- 4. Short-circuit recognized Booleans vs higher-order Boolean ops
shortConj :: Boolean -> (Unit -> Boolean) -> Boolean
shortConj a f = conj a (f unit)

shortDisj :: Boolean -> (Unit -> Boolean) -> Boolean
shortDisj a f = disj a (f unit)

applyBool :: (Boolean -> Boolean -> Boolean) -> Boolean -> Boolean -> Boolean
applyBool f a b = f a b

hoConj :: Boolean -> Boolean -> Boolean
hoConj = applyBool conj

hoDisj :: Boolean -> Boolean -> Boolean
hoDisj = applyBool disj
