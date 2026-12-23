module Main where

import Prim.Coerce (class Coercible)
import Safe.Coerce (coerce)

data Maybe a = Nothing | Just a
data Pair a b = Pair a b

newtype Age = Age Int

newtype Phantom :: Type -> Type
newtype Phantom a = Phantom Int
type role Phantom phantom

newtype PairWrap :: (Type -> Type) -> Type -> Type
newtype PairWrap f a = PairWrap (f a)

newtype Mu = Mu (Maybe Mu)

-- 1. Nested representational coercion: Array (Maybe Age) -> Array (Maybe Int)
coerceArr :: Array (Maybe Age) -> Array (Maybe Int)
coerceArr = coerce

-- 2. Phantom role coercion
coercePhantom :: Phantom Age -> Phantom String
coercePhantom = coerce

-- 3. Row coercion
coerceRow :: { a :: Age, b :: String } -> { a :: Int, b :: String }
coerceRow = coerce

-- 4. Higher-kinded partial constructor coercion
coerceHKPartial :: PairWrap (Pair Age) Age -> PairWrap (Pair Int) Int
coerceHKPartial = coerce

-- 5. Recursive newtype single-step unwrap/wrap
unwrapMu :: Mu -> Maybe Mu
unwrapMu = coerce

wrapMu :: Maybe Mu -> Mu
wrapMu = coerce

-- 6. Given Coercible constraint
coerceGiven :: forall f. Coercible (f Age) (f Int) => f Age -> f Int
coerceGiven = coerce

sampleArr :: Array (Maybe Int)
sampleArr = coerceArr [ Just (Age 10), Nothing, Just (Age 20) ]

samplePhantom :: Phantom String
samplePhantom = coercePhantom (Phantom 99 :: Phantom Age)

sampleRow :: { a :: Int, b :: String }
sampleRow = coerceRow { a: Age 42, b: "row" }

sampleHK :: PairWrap (Pair Int) Int
sampleHK = coerceHKPartial (PairWrap (Pair (Age 1) (Age 2)))

sampleMu :: Maybe Mu
sampleMu = unwrapMu (wrapMu (Just (Mu Nothing)))

sampleGiven :: Maybe Int
sampleGiven = coerceGiven (Just (Age 7))
