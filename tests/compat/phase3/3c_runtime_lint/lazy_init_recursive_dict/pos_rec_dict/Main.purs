module Main where

foreign import data Eff :: Type -> Type
foreign import pureEff :: forall a. a -> Eff a
foreign import bindEff :: forall a b. Eff a -> (a -> Eff b) -> Eff b
foreign import runEff :: forall a. Eff a -> a
foreign import addInt :: Int -> Int -> Int

class Functor f where
  map :: forall a b. (a -> b) -> f a -> f b

class Functor f <= Apply f where
  apply :: forall a b. f (a -> b) -> f a -> f b

class Apply f <= Applicative f where
  pure :: forall a. a -> f a

class Apply m <= Bind m where
  bind :: forall a b. m a -> (a -> m b) -> m b

ap :: forall m a b. Bind m => Applicative m => m (a -> b) -> m a -> m b
ap f a = bind f (\f1 -> bind a (\a1 -> pure (f1 a1)))

liftA1 :: forall f a b. Applicative f => (a -> b) -> f a -> f b
liftA1 f a = apply (pure f) a

-- Mutually recursive Effect-style dictionary initialization requiring guarded $runtime_lazy
instance Functor Eff where
  map = liftA1

instance Apply Eff where
  apply = ap

instance Applicative Eff where
  pure = pureEff

instance Bind Eff where
  bind = bindEff

resultMap :: Int
resultMap = runEff (map (addInt 10) (pure 32))

resultBind :: Int
resultBind = runEff (bind (pure 20) (\x -> pure (addInt x 22)))
