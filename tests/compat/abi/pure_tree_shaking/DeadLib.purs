module DeadLib where

import Data.Eq (class Eq, eq)

data Maybe a = Nothing | Just a

data Pair a b = Pair a b

data Tree a = Leaf a | Node (Tree a) (Tree a)

instance eqMaybe :: Eq a => Eq (Maybe a) where
  eq Nothing Nothing = true
  eq (Just x) (Just y) = eq x y
  eq _ _ = false

instance eqPair :: (Eq a, Eq b) => Eq (Pair a b) where
  eq (Pair a1 b1) (Pair a2 b2) = if eq a1 a2 then eq b1 b2 else false

mkBox :: forall a. a -> Maybe a
mkBox x = Just x

mkPair :: forall a b. a -> b -> Pair a b
mkPair a b = Pair a b

mkNode :: forall a. a -> a -> Tree a
mkNode a b = Node (Leaf a) (Leaf b)

-- Live export actually imported by Main
liveExport :: String
liveExport = "LIVE_ABI_SENTINEL"

-- Dead top-level pure applications, constructor calls, and dictionary calls.
-- Every single one MUST be annotated with `/* #__PURE__ */` so `bun build --minify`
-- completely eliminates them when only `liveExport` is imported!
dead01 :: Maybe String
dead01 = mkBox "DEAD_MARKER_01_PAYLOAD_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"

dead02 :: Maybe String
dead02 = mkBox "DEAD_MARKER_02_PAYLOAD_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"

dead03 :: Pair String String
dead03 = mkPair "DEAD_MARKER_03_LEFT" "DEAD_MARKER_03_RIGHT_CCCCCCCCCCCCCC"

dead04 :: Pair String String
dead04 = mkPair "DEAD_MARKER_04_LEFT" "DEAD_MARKER_04_RIGHT_DDDDDDDDDDDDDD"

dead05 :: Tree String
dead05 = mkNode "DEAD_MARKER_05_LEAF_A" "DEAD_MARKER_05_LEAF_B_EEEEEEEEEEEE"

dead06 :: Tree String
dead06 = mkNode "DEAD_MARKER_06_LEAF_A" "DEAD_MARKER_06_LEAF_B_FFFFFFFFFFFF"

dead07 :: Boolean
dead07 = eq (Just "DEAD_MARKER_07_DICT_EQ") (Just "DEAD_MARKER_07_OTHER")

dead08 :: Boolean
dead08 = eq (Pair 1 "DEAD_MARKER_08_PAIR_EQ") (Pair 2 "DEAD_MARKER_08_OTHER")

dead09 :: Maybe (Pair String Int)
dead09 = Just (Pair "DEAD_MARKER_09_NESTED_CTOR_GGGGGGGGGGGGGGGGGGGGGGGG" 9)

dead10 :: Maybe (Pair String Int)
dead10 = Just (Pair "DEAD_MARKER_10_NESTED_CTOR_HHHHHHHHHHHHHHHHHHHHHHHH" 10)

dead11 :: Tree (Maybe String)
dead11 = Node (Leaf (Just "DEAD_MARKER_11_DEEP")) (Leaf (Just "DEAD_MARKER_11_DEEP_2"))

dead12 :: Tree (Maybe String)
dead12 = Node (Leaf (Just "DEAD_MARKER_12_DEEP")) (Leaf (Just "DEAD_MARKER_12_DEEP_2"))
