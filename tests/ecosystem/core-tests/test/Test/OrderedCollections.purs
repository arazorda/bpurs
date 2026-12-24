module Test.OrderedCollections (runTests) where

import Prelude

import Data.Array as Array
import Data.Foldable (foldl)
import Data.Map as Map
import Data.Maybe (Maybe(..))
import Data.Set as Set
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Test.Assert (assertEqual)

runTests :: Effect Int
runTests = do
  -- Data.Map (2-3 balanced tree)
  let
    m0 = Map.fromFoldable [ Tuple "c" 3, Tuple "a" 1, Tuple "b" 2, Tuple "d" 4 ]
    m1 = Map.insert "e" 5 (Map.delete "b" m0)
  assertEqual { expected: 4, actual: Map.size m0 }
  assertEqual { expected: Just 2, actual: Map.lookup "b" m0 }
  assertEqual { expected: Nothing, actual: Map.lookup "b" m1 }
  assertEqual { expected: Just 5, actual: Map.lookup "e" m1 }
  assertEqual { expected: [ "a", "c", "d", "e" ], actual: Array.fromFoldable (Map.keys m1) }
  assertEqual { expected: [ 1, 3, 4, 5 ], actual: Array.fromFoldable (Map.values m1) }
  let mUnion = Map.unionWith (+) m0 (Map.fromFoldable [ Tuple "a" 10, Tuple "z" 99 ])
  assertEqual { expected: Just 11, actual: Map.lookup "a" mUnion }
  assertEqual { expected: Just 99, actual: Map.lookup "z" mUnion }
  let mInter = Map.intersectionWith (*) m0 (Map.fromFoldable [ Tuple "a" 7, Tuple "c" 8 ])
  assertEqual { expected: [ Tuple "a" 7, Tuple "c" 24 ], actual: Map.toUnfoldable mInter }
  -- Larger map insert/delete stress (200 keys)
  let
    bigMap = foldl (\acc i -> Map.insert i (i * i) acc) Map.empty (Array.range 1 200)
    bigMap2 = foldl (\acc i -> if mod i 2 == 0 then Map.delete i acc else acc) bigMap (Array.range 1 200)
  assertEqual { expected: 200, actual: Map.size bigMap }
  assertEqual { expected: 100, actual: Map.size bigMap2 }
  assertEqual { expected: Just 169, actual: Map.lookup 13 bigMap2 }
  assertEqual { expected: Nothing, actual: Map.lookup 14 bigMap2 }
  -- Data.Set
  let
    s1 = Set.fromFoldable [ 1, 2, 3, 4 ]
    s2 = Set.fromFoldable [ 3, 4, 5, 6 ]
  assertEqual { expected: [ 1, 2, 3, 4, 5, 6 ], actual: Array.fromFoldable (Set.union s1 s2) }
  assertEqual { expected: [ 3, 4 ], actual: Array.fromFoldable (Set.intersection s1 s2) }
  assertEqual { expected: [ 1, 2 ], actual: Array.fromFoldable (Set.difference s1 s2) }
  assertEqual { expected: true, actual: Set.subset (Set.fromFoldable [ 2, 3 ]) s1 }
  assertEqual { expected: false, actual: Set.member 9 s1 }
  pure 18
