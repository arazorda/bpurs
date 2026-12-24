module Test.Arrays (runTests) where

import Prelude

import Data.Array as Array
import Data.Array.NonEmpty as NEA
import Data.Foldable (foldl, foldr, maximum, sum)
import Data.Maybe (Maybe(..))
import Data.Traversable (traverse)
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Test.Assert (assertEqual)

runTests :: Effect Int
runTests = do
  let xs = [ 3, 1, 4, 1, 5, 9, 2, 6, 5, 3 ]
  assertEqual { expected: 10, actual: Array.length xs }
  assertEqual { expected: [ 1, 1, 2, 3, 3, 4, 5, 5, 6, 9 ], actual: Array.sort xs }
  assertEqual { expected: [ 1, 2, 3, 4, 5, 6, 9 ], actual: Array.nub (Array.sort xs) }
  assertEqual { expected: [ 3, 1, 4, 5, 9, 2, 6 ], actual: Array.nub xs }
  assertEqual { expected: Just 3, actual: Array.head xs }
  assertEqual { expected: Just 3, actual: Array.last xs }
  assertEqual { expected: Just 5, actual: Array.index xs 4 }
  assertEqual { expected: Nothing, actual: Array.index xs 99 }
  assertEqual { expected: [ 0, 1, 2, 3, 4 ], actual: Array.range 0 4 }
  assertEqual { expected: [ 4, 3, 2, 1, 0 ], actual: Array.reverse (Array.range 0 4) }
  assertEqual { expected: [ 2, 4, 6 ], actual: Array.filter (\n -> mod n 2 == 0) [ 1, 2, 3, 4, 5, 6 ] }
  assertEqual { expected: [ 10, 20, 30 ], actual: Array.mapMaybe (\x -> if x > 0 then Just (x * 10) else Nothing) [ -1, 1, 0, 2, -5, 3 ] }
  assertEqual { expected: [ 1, 2, 3, 4 ], actual: Array.concat [ [ 1, 2 ], [], [ 3 ], [ 4 ] ] }
  assertEqual { expected: [ Tuple 1 "a", Tuple 2 "b" ], actual: Array.zip [ 1, 2, 3 ] [ "a", "b" ] }
  assertEqual { expected: { yes: [ 2, 4 ], no: [ 1, 3, 5 ] }, actual: Array.partition (\n -> mod n 2 == 0) [ 1, 2, 3, 4, 5 ] }
  assertEqual { expected: [ 1, 3, 6, 10 ], actual: Array.scanl (+) 0 [ 1, 2, 3, 4 ] }
  assertEqual { expected: 39, actual: sum xs }
  assertEqual { expected: "3-1-4", actual: foldr (\a b -> show a <> "-" <> b) "4" [ 3, 1 ] }
  assertEqual { expected: 15, actual: foldl (+) 0 [ 1, 2, 3, 4, 5 ] }
  assertEqual { expected: Just [ 2, 4, 6 ], actual: traverse (\n -> if n > 0 then Just (n * 2) else Nothing) [ 1, 2, 3 ] }
  assertEqual { expected: Nothing, actual: traverse (\n -> if n > 0 then Just (n * 2) else Nothing) [ 1, 0, 3 ] }
  assertEqual { expected: Just 9, actual: maximum xs }
  assertEqual { expected: Just 3, actual: NEA.head <$> NEA.fromArray xs }
  assertEqual { expected: Just [ 1, 2, 3 ], actual: Array.updateAt 1 2 [ 1, 99, 3 ] }
  assertEqual { expected: Just [ 1, 3 ], actual: Array.deleteAt 1 [ 1, 2, 3 ] }
  assertEqual { expected: Just [ 1, 2, 99, 3 ], actual: Array.insertAt 2 99 [ 1, 2, 3 ] }
  pure 26
