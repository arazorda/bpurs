module RecordBuilders where

import Prelude

import ConvertableOptions (class ConvertOption, convertOptionsWithDefaults)
import Data.Symbol (class IsSymbol, reflectSymbol)
import Heterogeneous.Mapping (class MappingWithIndex, hmap, hmapWithIndex)
import Type.Proxy (Proxy)

type Fields = { a :: Int, b :: Int, c :: Int }
type Update = String -> Int -> Int

newtype Transform = Transform Update

instance mapField :: IsSymbol s => MappingWithIndex Transform (Proxy s) Int Int where
  mappingWithIndex (Transform f) key = f (reflectSymbol key)

instance convertField :: IsSymbol s => ConvertOption Transform s Int Int where
  convertOption (Transform f) key = f (reflectSymbol key)

indexed :: Update -> Fields -> Fields
indexed f = hmapWithIndex (Transform f)

plain :: (Int -> Int) -> Fields -> Fields
plain f = hmap f

options :: Update -> { a :: Int, x :: Int } -> Fields -> { a :: Int, b :: Int, c :: Int, x :: Int }
options f defaults provided = convertOptionsWithDefaults (Transform f) defaults provided

empty :: {} -> {}
empty input = hmapWithIndex (Transform (\_ x -> x)) input

-- Assignment to this key may invoke Object.prototype's setter.
prototypeKey :: { "__proto__" :: Int } -> { "__proto__" :: Int }
prototypeKey input = hmap (add 1) input

-- A ready field value and a computed update must share the same copy loop.
setA :: forall r. Int -> { a :: Int | r } -> { a :: Int | r }
setA value input = input { a = value }

changeAB :: forall r. Update -> { a :: Int, b :: Int | r } -> { a :: Int, b :: Int | r }
changeAB f input = input { a = f "a" input.a, b = f "b" input.b }
