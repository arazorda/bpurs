module Test.Lists (runTests) where

import Prelude

import Data.Array as Array
import Data.Foldable (foldl, sum)
import Data.List (List(..), (:))
import Data.List as List
import Data.List.Lazy as LazyList
import Data.Maybe (Maybe(..))
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Test.Assert (assertEqual)

runTests :: Effect Int
runTests = do
  let xs = 1 : 2 : 3 : 4 : 5 : Nil
  assertEqual { expected: 5, actual: List.length xs }
  assertEqual { expected: [ 5, 4, 3, 2, 1 ], actual: Array.fromFoldable (List.reverse xs) }
  assertEqual { expected: Just 1, actual: List.head xs }
  assertEqual { expected: Just 5, actual: List.last xs }
  assertEqual { expected: Just 3, actual: List.index xs 2 }
  assertEqual { expected: [ 2, 4 ], actual: Array.fromFoldable (List.filter (\n -> mod n 2 == 0) xs) }
  assertEqual { expected: [ 1, 1, 2, 3, 5 ], actual: Array.fromFoldable (List.sort (3 : 1 : 5 : 1 : 2 : Nil)) }
  assertEqual { expected: [ 3, 1, 5, 2 ], actual: Array.fromFoldable (List.nub (3 : 1 : 5 : 1 : 2 : Nil)) }
  assertEqual { expected: 15, actual: sum xs }
  assertEqual { expected: 120, actual: foldl (*) 1 xs }
  assertEqual { expected: [ Tuple 1 "a", Tuple 2 "b" ], actual: Array.fromFoldable (List.zip (1 : 2 : 3 : Nil) ("a" : "b" : Nil)) }
  assertEqual { expected: [ 10, 20, 30 ], actual: Array.fromFoldable (List.concatMap (\x -> (x * 10) : Nil) (1 : 2 : 3 : Nil)) }
  assertEqual { expected: [ 0, 1, 2, 3, 4 ], actual: Array.fromFoldable (List.range 0 4) }
  -- Lazy infinite list take/drop/filter
  let nats = LazyList.iterate (_ + 1) 1
  let evens = LazyList.take 5 (LazyList.filter (\n -> mod n 2 == 0) nats)
  assertEqual { expected: [ 2, 4, 6, 8, 10 ], actual: Array.fromFoldable evens }
  -- TCO stress: sum of 20,000 elements in strict List
  let big = List.range 1 20000
  assertEqual { expected: 200010000, actual: foldl (+) 0 big }
  pure 15
